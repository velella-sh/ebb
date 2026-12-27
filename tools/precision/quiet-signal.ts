// Compare the release line signal with the official end dates in `registry/`.
// Usage: node dist/tools/precision/quiet-signal.js                      rates from the committed set, offline
//        node dist/tools/precision/quiet-signal.js build <crawl-dir> <crawl-run-url>
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { purlIdentity } from "../../src/purl.js";
import { releaseLineOf } from "../../src/line-states.js";
import { deadlineForVersion, type RegistryV2Rule } from "../../src/registry.js";
import { lineStates } from "../importers/line-states.js";
import { isPrerelease, type PackageRecord } from "../importers/registry-crawl.js";
import { metric } from "../metrics/header.js";
import { capture, isMain } from "../process/exec.js";
import { caseMatcher, registryRules } from "../rules/rule-cases.js";
import type { CrawlRegistry } from "../top-packages/sources.js";
import { interval } from "./sample.js";

export const SET_FILE = "metrics/precision/quiet-signal-set.json";
export const RESULT_FILE = "metrics/precision/quiet-signal.json";
export const thresholds = [6, 12, 18, 24, 36];

const END_EVENTS = new Set(["end-of-life", "end-of-support", "scheduled-end-of-life"]);
const crawled: Record<string, CrawlRegistry> = {
  npm: "npm",
  pypi: "pypi",
  gem: "rubygems",
  cargo: "crates",
  composer: "packagist",
  nuget: "nuget",
};

export interface LabelledLine {
  registry: CrawlRegistry;
  purl: string;
  line: string;
  /** `supported`: a published version has an official end date after the observation day. */
  label: "ended" | "supported";
  /** Latest official end date among the line's versions. */
  end: string;
  rules: string[];
  /** UTC day of the newest release in the line. */
  released: string;
  /** A higher line has a stable release. */
  higher: boolean;
}

export type Excluded = "no-official-date" | "partly-dated";

/** The labelled lines of one crawled package. Nothing is inferred for a version no dated end rule covers. */
export function labelLines(
  registry: CrawlRegistry,
  record: PackageRecord,
  rules: ReadonlyMap<string, RegistryV2Rule>,
  match: ReturnType<typeof caseMatcher>,
  asOf: string,
): { lines: LabelledLine[]; excluded: Excluded[] } {
  const lines: LabelledLine[] = [];
  const excluded: Excluded[] = [];
  // From a far future every dated line is old, so its state says only whether a higher stable line exists.
  for (const { purl, line, state, date } of lineStates(registry, record, "9999-12-31")) {
    const ids = new Set<string>();
    const ends = (record.versions ?? [])
      .filter(([version, , yanked]) => !yanked && !isPrerelease(registry, version) && releaseLineOf(version) === line)
      .map(([version]) => {
        const dated = match({ purl, version, rules: [] }).flatMap((id) => {
          const rule = rules.get(id)!;
          const end = END_EVENTS.has(rule.event) ? deadlineForVersion(rule, version) : undefined;
          return end ? [{ id, end }] : [];
        });
        for (const { id } of dated) ids.add(id);
        return dated
          .map(({ end }) => end)
          .sort()
          .at(-1);
      });
    const known = ends.filter((end) => end !== undefined).sort();
    const end = known.at(-1);
    if (!end) {
      excluded.push("no-official-date");
      continue;
    }
    const supported = end > asOf;
    if (!supported && known.length < ends.length) {
      excluded.push("partly-dated");
      continue;
    }
    lines.push({
      registry,
      purl,
      line,
      label: supported ? "supported" : "ended",
      end,
      rules: [...ids].sort(),
      released: date,
      higher: state === "superseded",
    });
  }
  return { lines, excluded };
}

/** The day `months` before `day`; a release on or before it is that old. */
export function monthsBefore(day: string, months: number): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1 - months, date)).toISOString().slice(0, 10);
}

const rate = (errors: number, total: number) => ({
  errors,
  total,
  rate: total ? errors / total : null,
  interval: total ? interval(errors, total) : null,
});

/**
 * False alarms are supported lines the signal flags; misses are ended lines it does not flag.
 * `silent` flags any line without a release for `months`; `quiet` also requires no higher stable line.
 */
export function measure(lines: readonly LabelledLine[], asOf: string) {
  const slices: Record<string, (line: LabelledLine) => boolean> = { all: () => true };
  for (const registry of [...new Set(lines.map((line) => line.registry))].sort())
    slices[registry] = (line) => line.registry === registry;
  slices["latest-line"] = (line) => !line.higher;
  slices["older-line"] = (line) => line.higher;
  slices["below-1.0"] = (line) => line.line.startsWith("0.");
  slices["ended-within-a-year"] = (line) => line.label === "ended" && line.end > monthsBefore(asOf, 12);

  return Object.entries(slices).map(([slice, includes]) => {
    const rows = lines.filter(includes);
    const supported = rows.filter((row) => row.label === "supported");
    const ended = rows.filter((row) => row.label === "ended");
    return {
      slice,
      lines: rows.length,
      packages: new Set(rows.map((row) => row.purl)).size,
      results: thresholds.flatMap((months) => {
        const cutoff = monthsBefore(asOf, months);
        return (["silent", "quiet"] as const).map((signal) => {
          const flags = (row: LabelledLine) => row.released <= cutoff && (signal === "silent" || !row.higher);
          return {
            months,
            signal,
            falseAlarms: rate(supported.filter(flags).length, supported.length),
            misses: rate(ended.filter((row) => !flags(row)).length, ended.length),
          };
        });
      }),
    };
  });
}

async function build(directory: string, run: string) {
  const all = await registryRules(".");
  const match = caseMatcher(all);
  const rules = new Map(all.map((rule) => [rule.id, rule]));
  const identities = new Set(all.filter((rule) => END_EVENTS.has(rule.event)).map((rule) => purlIdentity(rule.purl)));
  const lines: LabelledLine[] = [];
  const excluded: Record<Excluded, number> = { "no-official-date": 0, "partly-dated": 0 };
  const inputs = [];
  let asOf = "";
  for (const registry of Object.values(crawled)) {
    const folder = join(directory, `registry-crawl-${registry}`);
    const file = join(folder, `${registry}.jsonl.gz`);
    const state = JSON.parse(await readFile(join(folder, "state.json"), "utf8")) as { run: string };
    const day = state.run.slice(0, 10);
    asOf ||= day;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
    inputs.push({ registry, crawled: state.run, sha256: hash.digest("hex") });
    const input = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
    for await (const text of input) {
      const record = JSON.parse(text) as PackageRecord;
      const purl = lineStates(registry, record, day)[0]?.purl;
      if (!purl || !identities.has(purlIdentity(purl))) continue;
      const labelled = labelLines(registry, record, rules, match, asOf);
      lines.push(...labelled.lines);
      for (const reason of labelled.excluded) excluded[reason]++;
    }
  }
  lines.sort((a, b) => a.purl.localeCompare(b.purl, "en") || a.line.localeCompare(b.line, "en", { numeric: true }));
  const set = metric({
    schemaVersion: "ebb.signal-accuracy-set.v1",
    asOf,
    revision: capture("git", ["rev-parse", "HEAD"]),
    crawlRun: run,
    inputs,
    excluded,
    items: lines,
  });
  await writeFile(SET_FILE, JSON.stringify(set, null, 2) + "\n");
}

/** The committed result file as this set reproduces it. */
export function report(text: string): string {
  const set = JSON.parse(text) as { asOf: string; commit: string; items: LabelledLine[] };
  const value = metric({
    schemaVersion: "ebb.signal-accuracy.v1",
    asOf: set.asOf,
    revision: set.commit,
    set: SET_FILE,
    items: measure(set.items, set.asOf),
  });
  return JSON.stringify(value, null, 2) + "\n";
}

if (isMain(import.meta.url)) {
  const [mode, directory, run] = process.argv.slice(2);
  if (mode === "build") {
    if (!directory || !run) throw new Error("Usage: quiet-signal build <crawl-dir> <crawl-run-url>");
    await build(directory, run);
  }
  await writeFile(RESULT_FILE, report(await readFile(SET_FILE, "utf8")));
}
