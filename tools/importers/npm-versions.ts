import { createHash } from "node:crypto";
import { deprecatedTitle, noSuccessor, publisher } from "./registry-text.js";
import { measureHttpRun } from "./kit/metrics.js";
import { responseHash } from "./kit/cache.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { compareStrictSemver, isValidStrictSemver } from "../../src/vers/semver.js";
import { npmCache, NPM_PAUSED } from "./npm-cache.js";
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
import type { DraftRule, Importer, ImporterContext } from "./types.js";

export const NPM_DOWNLOAD_FLOOR = 100_000;
export const NPM_INSTALL_V1 = "application/vnd.npm.install-v1+json";

export interface NpmPackument {
  name?: string;
  url?: string;
  upstreamSha256?: string;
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

interface VersionEntry {
  version: string;
  message: string | undefined;
  prerelease: boolean;
  major: number;
}

interface RangeDraft {
  firstMajor: number;
  lastMajor: number;
  version: string;
  message: string;
  versions: string[];
  uniform: boolean;
}

export function deprecatedMajorRanges(packument: NpmPackument): DeprecatedMajorRange[] {
  const entries: VersionEntry[] = [];
  for (const [version, manifest] of Object.entries(packument.versions ?? {})) {
    if (!isValidStrictSemver(version)) continue;
    entries.push({
      version,
      message: npmMessage(manifest),
      prerelease: version.split("+", 1)[0]!.includes("-"),
      major: Number(version.replace(/^v/u, "").split(".", 1)[0]),
    });
  }
  entries.sort((left, right) => compareStrictSemver(left.version, right.version));
  const byMajor = new Map<number, VersionEntry[]>();
  for (const entry of entries) {
    const list = byMajor.get(entry.major);
    if (list) list.push(entry);
    else byMajor.set(entry.major, [entry]);
  }
  const drafts: RangeDraft[] = [];
  for (const [major, versions] of [...byMajor].sort(([left], [right]) => left - right)) {
    // Equivalent messages form runs. Unflagged prereleases are transparent exclusions; unflagged stable
    // versions and different messages end the run.
    const runs: { message: string; versions: string[] }[] = [];
    let run: { message: string; versions: string[] } | undefined;
    for (const entry of versions) {
      if (entry.message === undefined) {
        if (!entry.prerelease) run = undefined;
        continue;
      }
      if (!run || run.message !== entry.message) {
        run = { message: entry.message, versions: [entry.version] };
        runs.push(run);
      } else run.versions.push(entry.version);
    }
    if (!runs.length) continue;
    const uniform =
      runs.length === 1 &&
      versions.every((entry) => (entry.message === undefined ? entry.prerelease : entry.message === runs[0]!.message));
    for (const item of runs) {
      const draft: RangeDraft = {
        firstMajor: major,
        lastMajor: major,
        version: item.versions.at(-1)!,
        message: item.message,
        versions: [...item.versions],
        uniform,
      };
      const previous = drafts.at(-1);
      if (previous?.uniform && uniform && previous.lastMajor === major - 1 && previous.message === item.message) {
        previous.lastMajor = major;
        previous.version = draft.version;
        previous.versions.push(...draft.versions);
      } else drafts.push(draft);
    }
  }
  const unflaggedPrereleases = entries
    .filter((entry) => entry.message === undefined && entry.prerelease)
    .map((entry) => entry.version)
    .sort(compareStrictSemver);
  return drafts.map((draft) => {
    const lower = draft.versions[0]!;
    const upper = draft.version;
    const exclusions = unflaggedPrereleases
      .filter((version) => compareStrictSemver(version, lower) >= 0 && compareStrictSemver(version, upper) <= 0)
      .map((version) => `!=${version}`);
    const bounds =
      draft.versions.length === 1 && exclusions.length === 0 ? [lower] : [`>=${lower}`, ...exclusions, `<=${upper}`];
    return {
      firstMajor: draft.firstMajor,
      lastMajor: draft.lastMajor,
      vers: `vers:npm/${bounds.join("|")}`,
      version: upper,
      message: draft.message,
      versions: draft.versions,
    };
  });
}

export function npmPackumentRevision(packument: NpmPackument): string | undefined {
  return packument.modified ?? packument.time?.modified ?? packument.upstreamSha256;
}

export async function readPackument(context: ImporterContext, name: string): Promise<NpmPackument | undefined> {
  const url = packageMetadataUrl(name);
  try {
    const body = await context.fetchText(url, { accept: NPM_INSTALL_V1, redirect: "error" });
    let data: NpmPackument;
    try {
      data = JSON.parse(body) as NpmPackument;
    } catch {
      throw new Error(`Response from ${url} is not valid JSON.`);
    }
    if (typeof data.name !== "string" || data.name.toLowerCase() !== name.toLowerCase() || !data.versions) {
      throw new Error(`Unexpected npm packument at ${url}.`);
    }
    return {
      ...data,
      url: data.url ?? url,
      upstreamSha256: data.upstreamSha256 ?? createHash("sha256").update(body).digest("hex"),
    };
  } catch (error) {
    if (error instanceof Error && /HTTP 404\b/u.test(error.message)) return undefined;
    throw error;
  }
}

export async function draft(
  context: ImporterContext,
  name: string,
  span: { vers: string; message: string },
  suffix: string,
  title: string,
  observation: {
    latest?: string;
    versions?: string[];
    message?: string;
    revision?: string;
    sourceDigest?: string;
  },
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
          const perMajor = new Map<number, number>();
          const revision = npmPackumentRevision(packument);
          for (const range of deprecatedMajorRanges(packument)) {
            const count = perMajor.get(range.firstMajor) ?? 0;
            perMajor.set(range.firstMajor, count + 1);
            const suffix = `.major-${range.firstMajor}${count ? `-${count + 1}` : ""}`;
            const majors =
              range.firstMajor === range.lastMajor ? `${range.firstMajor}` : `${range.firstMajor}–${range.lastMajor}`;
            rules.push(
              await draft(context, name, range, suffix, deprecatedTitle(name, majors), {
                versions: range.versions,
                message: range.message,
                ...(revision ? { revision } : {}),
                ...(packument.upstreamSha256 ? { sourceDigest: packument.upstreamSha256 } : {}),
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
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    // 75 (EX_TEMPFAIL): the checkpoint is saved and the next run resumes it.
    process.exitCode = message.startsWith(NPM_PAUSED) ? 75 : 1;
  });
}
