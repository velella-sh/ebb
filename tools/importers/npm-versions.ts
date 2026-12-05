import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { compareStrictSemver, isValidStrictSemver } from "../../src/vers/semver.js";
import { readPublic } from "../coverage/top-flags.js";
import { NPM_CANDIDATES } from "./npm-candidates.js";
import { npmReplacement } from "./npm-replacement.js";
import { NPM_NAME, npmDeprecatedImporter, packageMetadataUrl, purlFor, ruleSlug } from "./npm.js";
import { recordingContext, writeRecording } from "./recording.js";
import { execute, runImporter } from "./run.js";
import { NPM_SELECTION, validateSelection, type NpmSelection } from "./selection/npm-top.js";
import { fetchJson, ImporterError, type DraftRule, type Importer, type ImporterContext } from "./types.js";

export const NPM_INSTALL_V1 = "application/vnd.npm.install-v1+json";

export interface NpmPackument {
  name?: string;
  "dist-tags"?: { latest?: string };
  versions?: Record<string, { deprecated?: unknown }>;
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
    if (previous?.lastMajor === major - 1) {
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
  return ranges.map((range) => {
    const lower = `${range.firstMajor}.0.0`;
    const exclusions = [...unflaggedPrereleases]
      .filter(([major]) => range.firstMajor <= major && major <= range.lastMajor)
      .flatMap(([, prereleases]) => prereleases)
      .filter((version) => !range.firstMajor || compareStrictSemver(version, lower) >= 0)
      .sort(compareStrictSemver)
      .map((version) => `!=${version}`);
    const bounds = [...(range.firstMajor ? [`>=${lower}`] : []), ...exclusions, `<${range.lastMajor + 1}.0.0-0`];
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
      : /\b(?:use|switch to) (?:your platform|native |the native )/iu.test(span.message)
        ? { replacement: span.message }
        : {}),
    sources: [
      { title: `${name} on npm`, url: `https://www.npmjs.com/package/${name}` },
      { title: `${name} registry metadata`, url: packageMetadataUrl(name) },
    ],
    "x-npm": { package: name, ...observation },
  };
}

export function npmSelectionImporter(mode: "latest" | "versions", candidates: readonly string[]): Importer {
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
      const ids = new Set<string>();
      for (const name of [...names.values()].sort()) {
        if (!NPM_NAME.test(name)) throw new Error(`Invalid npm package name: ${name}.`);
        const slug = ruleSlug(name);
        if (!slug || ids.has(slug)) {
          notes.push(`Skipped ${name}: generated rule id collides with another candidate.`);
          continue;
        }
        ids.add(slug);
        const packument = await readPackument(context, name);
        if (!packument) {
          notes.push(`Skipped ${name}: not found on npm.`);
          continue;
        }
        const entries = Object.entries(packument.versions ?? {});
        const latest = packument["dist-tags"]?.latest;
        const latestMessage = latest === undefined ? undefined : npmMessage(packument.versions?.[latest]);
        if (mode === "latest") {
          if (!latestMessage) continue;
          const flagged = entries.filter(([version, manifest]) => isValidStrictSemver(version) && npmMessage(manifest));
          if (flagged.length === 0) continue;
          const allFlagged = entries.every(
            ([version, manifest]) => isValidStrictSemver(version) && npmMessage(manifest),
          );
          const exact = flagged
            .map(([version]) => version)
            .sort(compareStrictSemver)
            .join("|");
          // A latest flag alone cannot establish that an older unflagged release was deprecated.
          rules.push(
            await draft(
              context,
              name,
              { vers: `vers:npm/${allFlagged ? "*" : exact}`, message: latestMessage },
              "",
              `${name} is deprecated`,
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
              await draft(context, name, range, suffix, `${name} majors ${majors} are deprecated`, {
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
      return { notes, rules };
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
      out: { type: "string" },
      record: { type: "string" },
      replay: { type: "string" },
    },
  });
  const mode = values.mode;
  if (mode !== "latest" && mode !== "versions") throw new Error("Choose --mode latest or --mode versions.");
  const selection = JSON.parse(await readFile(values.selection ?? NPM_SELECTION, "utf8")) as NpmSelection;
  validateSelection(selection);
  const importer = npmSelectionImporter(
    mode,
    selection.packages.map(({ name }) => name),
  );
  if (values.replay && values.record) throw new Error("Choose --record or --replay.");
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const cacheDirectory = values.cache === undefined ? undefined : join(values.cache, day);
  if (cacheDirectory) await mkdir(cacheDirectory, { recursive: true });
  let nextRequest = 0;
  const live: ImporterContext = {
    now,
    async fetchText(url, options) {
      const file =
        cacheDirectory &&
        join(
          cacheDirectory,
          createHash("sha256")
            .update(url + "\n" + (options?.accept ?? ""))
            .digest("hex"),
        );
      if (file) {
        const cached = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "ENOENT") throw error;
          return undefined;
        });
        if (cached !== undefined) return cached;
      }
      // Up to eight official registry requests per second, including successor lookups.
      await delay(Math.max(0, nextRequest - Date.now()));
      nextRequest = Date.now() + 125;
      const response = await readPublic(url, options?.accept, true);
      if (response.status === 404) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      if (!file) return response.body;
      const manifest = JSON.parse(response.body) as NpmPackument & { version?: string; deprecated?: unknown };
      // Keep every registry field this importer uses, without storing installation metadata for 5,000 packages.
      const body = JSON.stringify(
        options?.accept === NPM_INSTALL_V1
          ? {
              name: manifest.name,
              "dist-tags": manifest["dist-tags"],
              versions:
                manifest.versions &&
                Object.fromEntries(
                  Object.entries(manifest.versions).map(([version, row]) => [version, { deprecated: row.deprecated }]),
                ),
            }
          : { name: manifest.name, version: manifest.version, deprecated: manifest.deprecated },
      );
      await writeFile(file, body);
      return body;
    },
  };
  const recorder = values.record === undefined ? undefined : recordingContext(live);
  const result = await (values.replay
    ? execute(importer, { replay: values.replay })
    : runImporter(importer, recorder?.context ?? live)
  ).finally(async () => {
    if (values.record && recorder) await writeRecording(values.record, recorder.recording(importer.id));
  });
  const output = JSON.stringify(result, null, 2) + "\n";
  if (values.out === undefined) process.stdout.write(output);
  else await writeFile(values.out, output);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
