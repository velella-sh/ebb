import { deprecatedTitle, noSuccessor, publisher } from "./registry-text.js";
import { measureHttpRun } from "./kit/metrics.js";
import { responseHash } from "./kit/cache.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { compareStrictSemver, isValidStrictSemver } from "../../src/vers/semver.js";
import { npmCache } from "./npm-cache.js";
import { NPM_CANDIDATES, runtimeDependencyNames } from "./npm-candidates.js";
import { npmReplacement, replacementMention } from "./npm-replacement.js";
import { NPM_NAME, npmDeprecatedImporter, packageMetadataUrl, purlFor, ruleSlug } from "./npm.js";
import { recordingContext, writeRecording } from "./recording.js";
import { execute, runImporter } from "./run.js";
import {
  downloadBatches,
  NPM_SELECTION,
  rankDownloads,
  validateSelection,
  type NpmSelection,
} from "./selection/npm-top.js";
import { sourceHash } from "../safety/anomaly.js";
import { recordsClaim } from "../rule-checks/machine/claim.js";
import { recordsSuccessor } from "../rule-checks/machine/successor.js";
import { fetchJson, type DraftRule, type Importer, type ImporterContext } from "./types.js";

export const NPM_DOWNLOAD_FLOOR = 100_000;
export const NPM_INSTALL_V1 = "application/vnd.npm.install-v1+json";

export interface NpmPackument {
  name?: string;
  "dist-tags"?: { latest?: string };
  modified?: string;
  time?: { modified?: string };
  versions?: Record<string, NpmManifest>;
}

interface NpmManifest {
  deprecated?: unknown;
  dependencies?: Record<string, unknown>;
  optionalDependencies?: Record<string, unknown>;
}

export interface DeprecatedMajorRange {
  firstMajor: number;
  lastMajor: number;
  vers: string;
  version: string;
  message: string;
  versions: string[];
}

export const npmMessage = (version: { deprecated?: unknown } | undefined): string | undefined =>
  typeof version?.deprecated === "string" && version.deprecated.trim() ? version.deprecated : undefined;

export function deprecatedMajorRanges(packument: NpmPackument): DeprecatedMajorRange[] {
  const byMajor = new Map<number, [string, string | undefined][]>();
  const unflaggedPrereleases = new Map<number, string[]>();
  for (const [version, manifest] of Object.entries(packument.versions ?? {})) {
    if (!isValidStrictSemver(version)) continue;
    const major = Number(version.replace(/^v/u, "").split(".", 1)[0]);
    const message = npmMessage(manifest);
    if (version.split("+", 1)[0]?.includes("-")) {
      if (!message) {
        const existing = unflaggedPrereleases.get(major);
        if (existing) existing.push(version);
        else unflaggedPrereleases.set(major, [version]);
      }
      continue;
    }
    const entry: [string, string | undefined] = [version, message];
    const entries = byMajor.get(major);
    if (entries) entries.push(entry);
    else byMajor.set(major, [entry]);
  }
  const ranges: Omit<DeprecatedMajorRange, "vers">[] = [];
  for (const [major, versions] of [...byMajor].sort(([a], [b]) => a - b)) {
    if (versions.some(([, message]) => message === undefined) || major === Number.MAX_SAFE_INTEGER) continue;
    versions.sort(([a], [b]) => compareStrictSemver(a, b));
    const [version, message] = versions.at(-1)!;
    const previous = ranges.at(-1);
    const uniform = versions.every(([, text]) => text === message);
    if (
      uniform &&
      previous?.lastMajor === major - 1 &&
      previous.message === message &&
      previous.versions.every((version) => npmMessage(packument.versions?.[version]) === message)
    ) {
      previous.lastMajor = major;
      previous.version = version;
      previous.message = message!;
      previous.versions.push(...versions.map(([version]) => version));
    } else
      ranges.push({
        firstMajor: major,
        lastMajor: major,
        version,
        message: message!,
        versions: versions.map(([version]) => version),
      });
  }
  return ranges
    .filter(({ versions }) => versions.length > 1)
    .map((range) => {
      const lower = range.versions[0]!;
      const upper = range.version;
      const exclusions = [...unflaggedPrereleases]
        .filter(([major]) => range.firstMajor <= major && major <= range.lastMajor)
        .flatMap(([, prereleases]) => prereleases)
        .filter((version) => compareStrictSemver(version, lower) >= 0 && compareStrictSemver(version, upper) <= 0)
        .sort(compareStrictSemver)
        .map((version) => `!=${version}`);
      const bounds = [`>=${lower}`, ...exclusions, `<=${upper}`];
      return { ...range, vers: `vers:npm/${bounds.join("|")}` };
    });
}

export async function readPackument(context: ImporterContext, name: string): Promise<NpmPackument | undefined> {
  const url = packageMetadataUrl(name);
  try {
    const data = await fetchJson<NpmPackument>(context, url, { accept: NPM_INSTALL_V1, redirect: "error" });
    if (typeof data.name !== "string" || data.name.toLowerCase() !== name.toLowerCase() || !data.versions) {
      throw new Error(`Unexpected npm packument at ${url}.`);
    }
    return data;
  } catch (error) {
    if (error instanceof Error && /HTTP 404\b/u.test(error.message)) return undefined;
    throw error;
  }
}

async function draft(
  context: ImporterContext,
  name: string,
  span: { vers: string; message: string },
  suffix: string,
  title: string,
  observation: { latest?: string; versions?: string[] },
): Promise<DraftRule> {
  const replacement = await npmReplacement(context, span.message, name);
  return {
    id: `npm.package.${ruleSlug(name)}${suffix}.deprecated`,
    ecosystem: "npm",
    purl: purlFor(name),
    vers: span.vers,
    event: "deprecated",
    title,
    summary: span.message,
    severity: "medium",
    confidence: "likely",
    ...(replacement
      ? { replacements: [replacement], replacement: replacement.name }
      : replacementMention(span.message, name)
        ? {}
        : { noSuccessor: noSuccessor(packageMetadataUrl(name)) }),
    singleSource: publisher("npm"),
    sources: [{ title: `${name} registry metadata`, url: packageMetadataUrl(name) }],
    "x-npm": observation,
  };
}

export async function npmDependencyClosure(
  context: ImporterContext,
  selection: Pick<NpmSelection, "window" | "packages">,
  load: (name: string) => Promise<NpmPackument | undefined>,
): Promise<Record<string, string>> {
  const seen = new Set(selection.packages.map(({ name }) => name));
  const floor = NPM_DOWNLOAD_FLOOR;
  const { start, end } = selection.window;
  const parents: Record<string, string> = Object.create(null);
  let frontier = [...seen];
  while (frontier.length) {
    const discovered = new Map<string, string>();
    for (const parent of frontier) {
      const packument = await load(parent);
      const latest = packument?.["dist-tags"]?.latest;
      const manifest = latest ? packument.versions?.[latest] : undefined;
      if (!manifest) continue;
      for (const name of runtimeDependencyNames(manifest)) {
        if (NPM_NAME.test(name) && !seen.has(name)) {
          seen.add(name);
          discovered.set(name, parent);
        }
      }
    }
    frontier = [];
    for (const names of downloadBatches([...discovered.keys()])) {
      const url = `https://api.npmjs.org/downloads/point/${start}:${end}/${names.join(",")}`;
      let body: string;
      try {
        body = await context.fetchText(url, { redirect: "error" });
      } catch (error) {
        if (names.length === 1 && error instanceof Error && /HTTP 404\b/u.test(error.message)) continue;
        throw error;
      }
      const result = rankDownloads([{ names, body }], 0);
      if (result.window && (result.window.start !== start || result.window.end !== end))
        throw new Error("Dependency downloads did not match the ranked selection window.");
      for (const { name, weeklyDownloads } of result.packages) {
        if (weeklyDownloads < floor) continue;
        parents[name] = discovered.get(name)!;
        frontier.push(name);
      }
    }
  }
  return parents;
}

export function npmSelectionImporter(
  mode: "latest" | "versions",
  candidates: readonly string[],
  selection?: Pick<NpmSelection, "window" | "packages">,
): Importer {
  return {
    ...npmDeprecatedImporter,
    id: mode === "latest" ? "npm-deprecated" : "npm-deprecated-versions",
    description:
      mode === "latest" ? npmDeprecatedImporter.description : "Whole major lines deprecated by npm publishers",
    async import(context) {
      const notes: string[] = [];
      const rules: DraftRule[] = [];
      const names = new Map<string, string>();
      for (const name of candidates) names.set(name.toLowerCase(), name);
      for (const name of NPM_CANDIDATES) {
        if (mode === "latest" || names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
      }
      const packuments = new Map<string, NpmPackument | undefined>();
      const load = async (name: string) => {
        if (!packuments.has(name)) packuments.set(name, await readPackument(context, name));
        return packuments.get(name);
      };
      const dependencyParents = selection ? await npmDependencyClosure(context, selection, load) : undefined;
      for (const name of Object.keys(dependencyParents ?? {})) names.set(name, name);
      const ids = new Set<string>();
      const observedPurls: string[] = [];
      for (const name of [...names.values()].sort()) {
        if (!NPM_NAME.test(name)) throw new Error(`Invalid npm package name: ${name}.`);
        const slug = ruleSlug(name);
        if (!slug || ids.has(slug)) {
          notes.push(`Skipped ${name}: generated rule id collides with another candidate.`);
          continue;
        }
        ids.add(slug);
        const packument = await load(name);
        if (!packument) {
          notes.push(`Skipped ${name}: not found on npm.`);
          continue;
        }
        const entries = Object.entries(packument.versions ?? {});
        const latest = packument["dist-tags"]?.latest;
        const manifest = latest === undefined ? undefined : packument.versions?.[latest];
        if (manifest && entries.length) observedPurls.push(purlFor(name));
        const latestMessage = npmMessage(manifest);
        if (mode === "latest") {
          if (!latestMessage) continue;
          const flagged = entries.filter(([version, manifest]) => isValidStrictSemver(version) && npmMessage(manifest));
          if (flagged.length === 0) continue;
          // A single replacement must apply to every selected version.
          const target = replacementMention(latestMessage, name)?.name;
          if (target && flagged.some(([, row]) => replacementMention(npmMessage(row)!, name)?.name !== target)) {
            notes.push("Skipped " + name + ": deprecated versions disagree about the replacement.");
            continue;
          }
          const exact = flagged
            .map(([version]) => version)
            .sort(compareStrictSemver)
            .join("|");
          // A latest flag alone cannot establish that an older unflagged release was deprecated.
          rules.push(
            await draft(
              context,
              name,
              { vers: `vers:npm/${exact}`, message: latestMessage },
              "",
              deprecatedTitle(name),
              { latest: latest! },
            ),
          );
        } else {
          // The latest importer already represents these packages using the actual per-version flags.
          if (latestMessage) continue;
          for (const range of deprecatedMajorRanges(packument)) {
            const suffix = `.major-${range.firstMajor}`;
            const majors =
              range.firstMajor === range.lastMajor ? `${range.firstMajor}` : `${range.firstMajor}–${range.lastMajor}`;
            rules.push(
              await draft(context, name, range, suffix, deprecatedTitle(name, majors), {
                versions: range.versions,
              }),
            );
          }
        }
      }
      if (rules.length > 0)
        notes.push(
          "Official flags captured. Archive and review evidence are pending; review these drafts before adding rules.",
        );
      return { notes, rules, observedPurls, ...(dependencyParents && { dependencyParents }) };
    },
  };
}

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      mode: { type: "string" },
      cache: { type: "string" },
      selection: { type: "string" },
      "gap-candidates": { type: "boolean" },
      out: { type: "string" },
      record: { type: "string" },
      replay: { type: "string" },
      "http-metrics": { type: "string" },
    },
  });
  const mode = values.mode;
  if (mode !== "latest" && mode !== "versions" && mode !== "both")
    throw new Error("Choose --mode latest, --mode versions, or --mode both.");
  if (mode === "both" && (!values.out || values.record || values.replay))
    throw new Error("--mode both needs an output directory and a live scan.");
  const selection = JSON.parse(await readFile(values.selection ?? NPM_SELECTION, "utf8")) as NpmSelection;
  validateSelection(selection, values.selection ? selection.packages?.length : undefined);
  if (values.replay && values.record) throw new Error("Choose --record or --replay.");

  const names = selection.packages.map(({ name }) => name);
  if (values["gap-candidates"]) {
    const { additionalNames, readCandidates } = await import("../gap-discovery/apply.js");
    names.push(...additionalNames("npm-deprecated", readCandidates()));
  }
  const modes: ("latest" | "versions")[] = mode === "both" ? ["latest", "versions"] : [mode];
  const ids = modes.map((kind) => (kind === "latest" ? "npm-deprecated" : "npm-deprecated-versions"));
  await measureHttpRun(
    values["http-metrics"],
    ids,
    responseHash(JSON.stringify(values["gap-candidates"] ? [selection.packages, names] : selection.packages)),
    async (onRequest) => {
      const live = values.replay
        ? undefined
        : await npmCache(values.cache ?? ".cache/npm-ranked", undefined, undefined, undefined, undefined, onRequest);
      for (const kind of modes) {
        const importer = npmSelectionImporter(kind, names, selection);
        const recorder = live && (values.record || mode === "both") ? recordingContext(live) : undefined;
        const result = await (values.replay
          ? execute(importer, { replay: values.replay })
          : runImporter(importer, recorder?.context ?? live!)
        ).finally(async () => {
          if (values.record && recorder) await writeRecording(values.record, recorder.recording(importer.id));
        });
        const output = JSON.stringify(result, null, 2) + "\n";
        if (mode === "both") {
          const directory = join(values.out!, importer.id);
          await mkdir(directory, { recursive: true });
          const recorded = recorder!.recording(importer.id);
          const responses = recorded.responses.filter(
            ({ url, body }) =>
              body !== undefined && result.rules.some((rule) => recordsClaim(rule, url) || recordsSuccessor(rule, url)),
          );
          await Promise.all([
            writeFile(join(directory, "source.json"), output),
            writeFile(join(directory, "source-hash"), sourceHash(result) + "\n"),
            writeFile(join(directory, "generation-status"), "success\n"),
            writeRecording(join(directory, "registry-evidence.json"), { ...recorded, responses }),
          ]);
        } else if (values.out === undefined) process.stdout.write(output);
        else await writeFile(values.out, output);
      }
    },
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
