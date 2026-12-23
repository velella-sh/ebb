/**
 * Bioconductor releases and package sets as compatibility rows that require an R line. Only the release
 * channel becomes a row. A package missing from an index is an observation, never a retirement claim.
 *
 *   node dist/tools/importers/bioconductor-lifecycle.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/bioconductor-lifecycle.js --record   read Bioconductor again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { CompatibilityRow, CompatibilityTable } from "../../src/compat.js";
import { formatPurl } from "../../src/purl.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { decodeEntities, stripHtml } from "./html.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { archiveCapture, liveContext } from "./kit/http.js";
import { sortCompatibilityRows } from "./kubernetes-compatibility.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/bioconductor-lifecycle.json";
export const RECORDING_PATH = "tests/importers/recordings/bioconductor-lifecycle/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/bioconductor-lifecycle/baseline.json";
export const TABLE_PATH = "registry/tables/bioconductor-lifecycle.compat.json";
export const COVERAGE_PATH = "metrics/coverage/bioconductor-lifecycle.json";
export const ANNOUNCEMENTS_URL = "https://bioconductor.org/about/release-announcements/";
export const CONFIG_URL = "https://bioconductor.org/config.yaml";
export const REMOVED_URL = "https://bioconductor.org/about/removed-packages/";
export const packagesUrl = (release: string) =>
  `https://bioconductor.org/packages/${release}/bioc/src/contrib/PACKAGES`;
const R_PURL = "pkg:generic/r";
const REQUEST_CAP = 30;
/** An index holds a little less than the announced count; far less means a partial response. */
const COMPLETE_SHARE = 0.9;

export interface BioconductorSelection {
  schemaVersion: "ebb.bioconductor-lifecycle.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  /** The archived copy of the release announcements that the release rows cite. */
  archiveUrl?: string;
  /** Releases whose package index is read. */
  releases: string[];
  packages: string[];
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

export interface Release {
  version: string;
  date: string;
  r: string;
  software: number;
  announcement?: string;
}

const sha256 = (data: string) => createHash("sha256").update(data).digest("hex");
const HEADER = /^# ebb-source sha256=([0-9a-f]{64})(?: packages=(\d+))?\n/u;

export function selectionDigest({ digest: _digest, ...core }: BioconductorSelection) {
  return sha256(JSON.stringify(core));
}

const order = (left: string, right: string) => left.localeCompare(right, "en", { numeric: true });

function day(value: string): string {
  const time = Date.parse(`${value} UTC`);
  if (!Number.isFinite(time)) throw new ImporterError(`Invalid Bioconductor date "${value}".`);
  return isoDate(new Date(time));
}

export function parseAnnouncements(html: string): Release[] {
  const table = /<tbody>([\s\S]*?)<\/tbody>/u.exec(html)?.[1] ?? "";
  const releases = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/gu)].map(([, row]) => {
    const cells = [...row!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gu)].map(([, cell]) => cell!);
    const [version, date, software, r] = cells.map((cell) => decodeEntities(stripHtml(cell)).trim());
    if (!/^\d+\.\d+$/u.test(version ?? "") || !/^\d+\.\d+$/u.test(r ?? "") || !/^\d+$/u.test(software ?? ""))
      throw new ImporterError("Bioconductor returned a malformed release table.");
    const link = /href="(\/news\/[^"]+)"/u.exec(cells[0]!)?.[1];
    return {
      version: version!,
      date: day(date!),
      r: r!,
      software: Number(software),
      ...(link ? { announcement: new URL(link, ANNOUNCEMENTS_URL).href } : {}),
    };
  });
  if (!releases.length) throw new ImporterError("Bioconductor returned no release table.");
  return releases;
}

/** The R pairs, dates and channels of `config.yaml`, read by line so no YAML parser is needed. */
export function parseConfig(yaml: string) {
  const block = (name: string) =>
    new Map(
      [
        ...(new RegExp(`^${name}:.*\\n((?:[ \\t].*\\n)+)`, "mu").exec(yaml)?.[1] ?? "").matchAll(
          /^\s+["']([\d.]+)["']:\s*["']?([\d./]+)/gmu,
        ),
      ].map(([, key, value]) => [key!, value!]),
    );
  const scalar = (name: string) => {
    const value = new RegExp(`^${name}:\\s*"([\\d.]+)"`, "mu").exec(yaml)?.[1];
    if (!value) throw new ImporterError(`Bioconductor config has no ${name}.`);
    return value;
  };
  const r = block("r_ver_for_bioc_ver");
  if (!r.size) throw new ImporterError("Bioconductor config has no R version pairs.");
  return {
    release: scalar("release_version"),
    devel: scalar("devel_version"),
    r,
    dates: new Map([...block("release_dates")].map(([version, date]) => [version, day(date)])),
  };
}

/** Package names with the release that removed them, earliest first. */
export function parseRemoved(html: string): Map<string, string> {
  const removed = new Map<string, string>();
  for (const [, release, section] of html.matchAll(
    /<h2[^>]*>Packages removed with Bioconductor (\d+\.\d+)(?: release)?<\/h2>([\s\S]*?)(?=<h[23]|$)/gu,
  )) {
    // Only list items are removals; the prose below a list mentions packages that are merely deprecated.
    for (const [, name] of section!.matchAll(/<li><a [^>]*>([^<]+)<\/a><\/li>/gu))
      if (!removed.has(name!) || order(release!, removed.get(name!)!) < 0) removed.set(name!, release!);
  }
  if (!removed.size) throw new ImporterError("Bioconductor returned no removed packages.");
  return removed;
}

/** Package versions of one index. DCF stanzas only; no package code is fetched or run. */
export function parsePackages(body: string): { versions: Map<string, string>; total: number } {
  const versions = new Map<string, string>();
  for (const stanza of body.replace(HEADER, "").split(/\r?\n\r?\n/u)) {
    if (!stanza.trim()) continue;
    const name = /^Package: (\S+)$/mu.exec(stanza)?.[1];
    const version = /^Version: (\S+)$/mu.exec(stanza)?.[1];
    if (!name || !version) throw new ImporterError("Bioconductor returned a truncated package index.");
    versions.set(name, version);
  }
  return { versions, total: Number(HEADER.exec(body)?.[2] ?? versions.size) };
}

/** Keep only what the parsers read, under the digest of the whole response. */
export function compact(url: string, body: string, packages: readonly string[]): string {
  const header = `# ebb-source sha256=${sha256(body)}`;
  if (url.endsWith("/PACKAGES")) {
    const index = parsePackages(body);
    const kept = packages.flatMap((name) => {
      const version = index.versions.get(name);
      return version ? [`Package: ${name}\nVersion: ${version}\n`] : [];
    });
    return `${header} packages=${index.total}\n${kept.join("\n")}`;
  }
  if (url === CONFIG_URL) {
    // The full file also lists mirror contacts, which have no place in a recording.
    const kept = body.match(
      /^(?:release_version|devel_version):.*\n|^(?:r_ver_for_bioc_ver|release_dates):.*\n(?:[ \t].*\n)+/gmu,
    );
    return `${header}\n${(kept ?? []).join("")}`;
  }
  if (url === REMOVED_URL) {
    const lines = body.match(/<h2[^>]*>[^<]*<\/h2>|<li><a [^>]*>[^<]+<\/a><\/li>/gu) ?? [];
    const kept = lines.filter((line) => line.startsWith("<h2") || packages.some((name) => line.includes(`>${name}<`)));
    return `${header}\n${kept.join("\n")}\n`;
  }
  return body;
}

const rRange = (r: string) => {
  const [major, minor] = r.split(".").map(Number) as [number, number];
  return `vers:intdot/>=${major}.${minor}|<${major}.${minor + 1}`;
};

export async function collect(context: ImporterContext, selection: BioconductorSelection) {
  const accessedAt = isoDate(context.now);
  if (!selection.archiveUrl) throw new ImporterError("Missing the archived release announcements.");
  const releases = parseAnnouncements(await context.fetchText(ANNOUNCEMENTS_URL));
  // The release rows cite the archive, so the run records it too.
  await context.fetchText(selection.archiveUrl);
  const config = parseConfig(await context.fetchText(CONFIG_URL));
  const removed = parseRemoved(await context.fetchText(REMOVED_URL));
  const rows: CompatibilityRow[] = [];
  const unresolved: { key: string; reason: string }[] = [];
  const dates = new Map<string, string>();
  const lines = new Map<string, string>();
  for (const release of releases) {
    const key = `bioconductor ${release.version}`;
    const configured = config.r.get(release.version);
    if (configured !== release.r) {
      unresolved.push({ key, reason: `The announcements name R ${release.r}, config.yaml names ${configured}.` });
      continue;
    }
    const configuredDate = config.dates.get(release.version);
    if (configuredDate === release.date) dates.set(release.version, release.date);
    else
      unresolved.push({
        key,
        reason: `Release date is ${release.date} in the announcements and ${configuredDate ?? "absent"} in config.yaml.`,
      });
    lines.set(release.version, release.r);
    rows.push({
      id: `bioconductor.release.${release.version}`,
      subject: "pkg:generic/bioconductor",
      subjectVers: `vers:intdot/${release.version}`,
      requires: [{ purl: R_PURL, vers: rRange(release.r) }],
      kind: "documented",
      ...(dates.has(release.version) ? { effectiveFrom: release.date } : {}),
      source: { url: selection.archiveUrl, title: "Bioconductor release announcements", accessedAt },
      note: `Bioconductor ${release.version} works with R ${release.r}.${release.announcement ? ` Announcement: ${release.announcement}` : ""}`,
    });
  }
  const members: { release: string; name: string; version: string }[] = [];
  for (const version of selection.releases) {
    const release = releases.find((candidate) => candidate.version === version);
    const r = lines.get(version);
    if (!release || !r) throw new ImporterError(`Bioconductor ${version} has no agreed R line.`);
    const keys = selection.packages.map((name) => ({ name, key: `${version}/${name}` }));
    let body: string;
    try {
      body = await context.fetchText(packagesUrl(version));
    } catch (error) {
      if (!(error instanceof ImporterError && /HTTP (?:404|410)\b/u.test(error.message))) throw error;
      for (const { key } of keys) unresolved.push({ key, reason: "archive-missing: the package index is not served." });
      continue;
    }
    const index = parsePackages(body);
    if (index.total < release.software * COMPLETE_SHARE)
      throw new ImporterError(`Partial package index for Bioconductor ${version}: ${index.total} packages.`);
    for (const { name, key } of keys) {
      const listed = index.versions.get(name);
      if (!listed) {
        const since = removed.get(name);
        unresolved.push({
          key,
          reason:
            since && order(since, version) <= 0
              ? `officially-removed: removed with Bioconductor ${since}.`
              : "not-listed: absent from the index, with no removal notice for this release.",
        });
        continue;
      }
      // shortcut: intdot drops text after a hyphen, so such a version is refused until a scheme needs it.
      if (!/^\d+(?:\.\d+)*$/u.test(listed)) throw new ImporterError(`Unsupported version ${name} ${listed}.`);
      members.push({ release: version, name, version: listed });
      rows.push({
        id: `bioconductor.${version}.${name}.${listed}`,
        subject: formatPurl({ type: "bioconductor", name }),
        subjectVers: `vers:intdot/${listed}`,
        requires: [{ purl: R_PURL, vers: rRange(r) }],
        kind: "documented",
        ...(dates.has(version) ? { effectiveFrom: dates.get(version)! } : {}),
        source: { url: packagesUrl(version), title: `Bioconductor ${version} software package index`, accessedAt },
        note: `Listed in Bioconductor ${version}, which works with R ${r}.`,
      });
    }
  }
  const development = { release: config.devel, r: config.r.get(config.devel) ?? null };
  return { rows: sortCompatibilityRows(rows), members, unresolved, development };
}

/** Claim content only, so a refresh that finds the same facts writes nothing. */
const claim = ({ source: { accessedAt: _accessedAt, url, ...source }, ...row }: CompatibilityRow) =>
  JSON.stringify({ ...row, source, url: url.startsWith("https://web.archive.org/") ? "archive" : url });

/** Rows are only added or revised. A later index without a package keeps the earlier membership. */
export function applyRows(table: CompatibilityTable, rows: readonly CompatibilityRow[]) {
  const byId = new Map(table.rows.map((row) => [row.id, row]));
  let changed = 0;
  for (const row of rows) {
    const current = byId.get(row.id);
    if (current && claim(current) === claim(row)) continue;
    byId.set(row.id, row);
    changed++;
  }
  return { table: { ...table, rows: sortCompatibilityRows([...byId.values()]) }, changed };
}

export function coverageReport(
  selection: BioconductorSelection,
  result: Awaited<ReturnType<typeof collect>>,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const covered = new Set(result.members.map(({ release, name }) => `${release}/${name}`));
  const numerator = baseline.eligibleKeys.filter((key) => covered.has(key)).length;
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator,
      denominator: baseline.eligibleKeys.length,
      growth: numerator - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: result.members.map(({ release, name, version }) => ({
      key: `${release}/${name}`,
      version,
      source: packagesUrl(release),
    })),
    releasePairs: result.rows.filter(({ subject }) => subject === "pkg:generic/bioconductor").length,
    unresolved: result.unresolved,
    development: result.development,
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "recorded Bioconductor indexes and release tables", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
    evidence: selection.archiveUrl,
  });
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<BioconductorSelection>(SELECTION_PATH);
  const table = await json<CompatibilityTable>(TABLE_PATH);
  if (values.record) {
    const now = new Date();
    const live = await scanCheckpoint(liveContext(), ".cache/bioconductor-lifecycle", isoDate(now), REQUEST_CAP);
    const compacted: ImporterContext = {
      now: live.now,
      fetchText: async (url, options) => compact(url, await live.fetchText(url, options), selection.packages),
    };
    // A release that became current since the last run joins the indexed set.
    const config = parseConfig(await compacted.fetchText(CONFIG_URL));
    if (!selection.releases.includes(config.release)) {
      selection.releases = [...selection.releases, config.release].sort(order);
      delete selection.archiveUrl;
    }
    selection.archiveUrl ??= await archiveCapture(ANNOUNCEMENTS_URL);
    const recorder = recordingContext(compacted);
    const fresh = await collect(recorder.context, selection);
    if (!applyRows(table, fresh.rows).changed) {
      console.log("Bioconductor releases are unchanged.");
      return;
    }
    await writeRecording(RECORDING_PATH, recorder.recording("bioconductor-lifecycle"));
    const saved = await readRecording(RECORDING_PATH);
    selection.capturedAt = saved.recordedAt;
    selection.inputs = saved.responses.map(({ url, body = "" }) => ({
      url,
      accessedAt: saved.recordedAt,
      sha256: HEADER.exec(body)?.[1] ?? sha256(body),
      pointer: url.endsWith("/PACKAGES") ? "Package" : url === CONFIG_URL ? "/r_ver_for_bioc_ver" : "table",
    }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording), selection);
  const second = await collect(replayContext(recording), selection);
  const applied = applyRows(table, first.rows);
  if (applied.changed) await writeFile(TABLE_PATH, `${JSON.stringify(applied.table, null, 2)}\n`);
  const report = coverageReport(
    selection,
    first,
    await json(BASELINE_PATH),
    isDeepStrictEqual(first, second) && !applyRows(applied.table, second.rows).changed,
  );
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`${applied.changed} Bioconductor rows changed.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
