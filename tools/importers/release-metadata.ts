// Collects per-version publication dates (and npm's public download count) into the release-metadata table.
// Maintainer tooling: it never runs in scans and never writes the registry on its own.
//
//   node dist/tools/importers/release-metadata.js npm:left-pad pypi:six [--versions N] [--out FILE] [--now YYYY-MM-DD]
//
// npm: the full packument `time` map gives each version's publication instant, and the npm downloads API
// gives a package-level weekly count. PyPI: the earliest `upload_time_iso_8601` among a release's files is its
// publication instant. PyPI's own API publishes no download numbers, so PyPI rows omit `usage`.

import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { compareStrictSemver, isValidStrictSemver } from "../../src/vers/semver.js";
import { isoDate } from "./canonical.js";
import { packageMetadataUrl, purlFor, NPM_NAME } from "./npm.js";
import { PYPI_NAME, normalizeProject } from "./pypi.js";
import { fetchJson, ImporterError, type ImporterContext } from "./types.js";

export const RELEASE_METADATA_SCHEMA = "ebb.release-metadata.v1" as const;

export interface ReleaseMetadataRow {
  purl: string;
  source: { url: string; accessedAt: string };
  releases: { version: string; releasedAt: string }[];
  usage?: {
    metric: "downloads";
    scope: "package" | "version";
    value: number;
    period: { start: string; end: string };
    observedAt: string;
    source: { url: string; accessedAt: string };
  };
}

export interface ReleaseMetadataTable {
  schemaVersion: typeof RELEASE_METADATA_SCHEMA;
  rows: ReleaseMetadataRow[];
}

interface NpmTimes {
  time?: Record<string, unknown>;
  versions?: Record<string, unknown>;
}

interface PypiJson {
  releases?: Record<string, { upload_time_iso_8601?: unknown; yanked?: unknown }[]>;
}

const DAY = /^\d{4}-\d{2}-\d{2}/u;

/** The calendar day of a registry timestamp, or undefined for anything that is not a real instant. */
function dayOf(value: unknown): string | undefined {
  if (typeof value !== "string" || !DAY.test(value)) return undefined;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : undefined;
}

/** Newest first by publication day, then version; unparsable or missing dates are skipped, never guessed. */
function newest(releases: ReleaseMetadataRow["releases"], limit: number | undefined): ReleaseMetadataRow["releases"] {
  const sorted = [...releases].sort(
    (a, b) =>
      b.releasedAt.localeCompare(a.releasedAt) ||
      (isValidStrictSemver(a.version) && isValidStrictSemver(b.version)
        ? compareStrictSemver(b.version, a.version)
        : b.version.localeCompare(a.version)),
  );
  return limit === undefined ? sorted : sorted.slice(0, limit);
}

export function npmReleases(packument: NpmTimes, limit?: number): ReleaseMetadataRow["releases"] {
  const releases: ReleaseMetadataRow["releases"] = [];
  for (const version of Object.keys(packument.versions ?? {})) {
    const releasedAt = dayOf(packument.time?.[version]);
    if (releasedAt) releases.push({ version, releasedAt });
  }
  return newest(releases, limit);
}

export function pypiReleases(json: PypiJson, limit?: number): ReleaseMetadataRow["releases"] {
  const releases: ReleaseMetadataRow["releases"] = [];
  for (const [version, files] of Object.entries(json.releases ?? {})) {
    const days = files.map((file) => dayOf(file.upload_time_iso_8601)).filter((day): day is string => !!day);
    const first = days.sort()[0];
    if (first) releases.push({ version, releasedAt: first });
  }
  return newest(releases, limit);
}

export async function npmRow(context: ImporterContext, name: string, limit?: number): Promise<ReleaseMetadataRow> {
  if (!NPM_NAME.test(name)) throw new ImporterError(`Not an npm package name: ${name}`);
  const observedAt = isoDate(context.now);
  const url = packageMetadataUrl(name);
  const releases = npmReleases(await fetchJson<NpmTimes>(context, url), limit);
  if (!releases.length) throw new ImporterError(`npm package ${name} has no dated versions.`);
  const row: ReleaseMetadataRow = { purl: purlFor(name), source: { url, accessedAt: observedAt }, releases };
  const downloadsUrl = `https://api.npmjs.org/downloads/point/last-week/${encodeURIComponent(name).replace("%40", "@")}`;
  const downloads = await fetchJson<{ downloads?: unknown; start?: unknown; end?: unknown }>(
    context,
    downloadsUrl,
  ).catch(() => undefined);
  if (
    downloads &&
    Number.isInteger(downloads.downloads) &&
    (downloads.downloads as number) >= 0 &&
    typeof downloads.start === "string" &&
    typeof downloads.end === "string" &&
    DAY.test(downloads.start) &&
    DAY.test(downloads.end)
  ) {
    row.usage = {
      metric: "downloads",
      scope: "package",
      value: downloads.downloads as number,
      period: { start: downloads.start, end: downloads.end },
      observedAt,
      source: { url: downloadsUrl, accessedAt: observedAt },
    };
  }
  return row;
}

export async function pypiRow(context: ImporterContext, name: string, limit?: number): Promise<ReleaseMetadataRow> {
  if (!PYPI_NAME.test(name)) throw new ImporterError(`Not a PyPI project name: ${name}`);
  const normalized = normalizeProject(name);
  const url = `https://pypi.org/pypi/${normalized}/json`;
  const releases = pypiReleases(await fetchJson<PypiJson>(context, url), limit);
  if (!releases.length) throw new ImporterError(`PyPI project ${name} has no dated releases.`);
  return { purl: `pkg:pypi/${normalized}`, source: { url, accessedAt: isoDate(context.now) }, releases };
}

/** Rows come out sorted by purl so a rerun over the same responses reproduces the same bytes. */
export async function importReleaseMetadata(
  context: ImporterContext,
  packages: readonly string[],
  limit?: number,
): Promise<ReleaseMetadataTable> {
  const rows: ReleaseMetadataRow[] = [];
  for (const entry of packages) {
    const [ecosystem, ...rest] = entry.split(":");
    const name = rest.join(":");
    if (ecosystem === "npm") rows.push(await npmRow(context, name, limit));
    else if (ecosystem === "pypi") rows.push(await pypiRow(context, name, limit));
    else throw new ImporterError(`Unsupported release-metadata package "${entry}"; use npm:<name> or pypi:<name>.`);
  }
  rows.sort((a, b) => a.purl.localeCompare(b.purl));
  return { schemaVersion: RELEASE_METADATA_SCHEMA, rows };
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { versions: { type: "string" }, out: { type: "string" }, now: { type: "string" } },
  });
  if (!positionals.length) throw new ImporterError("Give at least one npm:<name> or pypi:<name>.");
  const context: ImporterContext = {
    now: values.now ? new Date(`${values.now}T00:00:00Z`) : new Date(),
    async fetchText(url) {
      const response = await fetch(url, { headers: { accept: "application/json" }, redirect: "error" });
      if (!response.ok) throw new ImporterError(`GET ${url} failed: HTTP ${response.status}`);
      return response.text();
    },
  };
  const limit = values.versions ? Number(values.versions) : undefined;
  const text = `${JSON.stringify(await importReleaseMetadata(context, positionals, limit), null, 2)}\n`;
  if (values.out) await writeFile(values.out, text);
  else process.stdout.write(text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
