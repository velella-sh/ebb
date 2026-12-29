// Count how many npm packages of one release crawl bring old lines into their dependency tree.
// Usage: node dist/tools/ecosystem-report/report.js <directory with npm.jsonl.gz and state.json>
// The method is in docs/ecosystem-report.md. The npm history is large: give Node --max-old-space-size=12000.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync, gzipSync, inflateSync } from "node:zlib";
import type { DependencyGraph, DependencyRelease } from "../../src/dependency-graph.js";
import { releaseLineOf, type ReleaseLineState } from "../../src/line-states.js";
import { resolveReleases } from "../chokepoints/rank.js";
import { crawlPackagePurl } from "../importers/line-states.js";
import { metric } from "../metrics/header.js";
import { capture, isMain } from "../process/exec.js";
import { historicalReleases, readCrawlPackages } from "../release/build-dependency-graph.js";

const PIN_FILE = "metrics/ecosystem-report/pin.json";
const SUMMARY_FILE = "metrics/ecosystem-report/npm.json";
export const ROWS_FILE = "metrics/ecosystem-report/npm-packages.jsonl.gz";

/** One sampled package. The counts cover its dependencies, never the root. */
export interface Row {
  name: string;
  version: string;
  dependencies: number;
  superseded: number;
  quiet: number;
  /** Some release in the tree has requirements the crawl lacks or cannot resolve. */
  incomplete: boolean;
}

/** The release histories, packed per package: the published graph file cannot hold all of npm. */
async function historyGraph(read: () => ReturnType<typeof readCrawlPackages>): Promise<DependencyGraph> {
  const packed = new Map<string, Buffer>();
  for await (const { registry, record } of read()) {
    const lines = Object.entries(record.lines ?? {}).filter(([, { dependencies }]) => dependencies !== undefined);
    if (!lines.length) continue;
    const purl = crawlPackagePurl(registry, record.name);
    const history = historicalReleases(record, purl, lines.map(([line]) => line).sort());
    packed.set(purl, deflateSync(JSON.stringify([...history.values()].flat())));
  }
  return {
    lookup: async () => null,
    releases: async (purl) => {
      const bytes = packed.get(purl);
      return bytes ? (JSON.parse(inflateSync(bytes).toString()) as DependencyRelease[]) : [];
    },
  };
}

export async function packageRows(
  read: () => ReturnType<typeof readCrawlPackages>,
  asOf: string,
): Promise<{ sampled: number; rows: Row[] }> {
  const { roots, tops, releases, states } = await resolveReleases(read, asOf, await historyGraph(read));
  const old = new Map<string, ReleaseLineState["state"]>();
  for (const rows of states.values())
    for (const { purl, line, state } of rows) if (state !== "active") old.set(`${purl}\t${line}`, state);

  const rows = tops.map((top) => {
    const seen = new Set([top]);
    const counts = { superseded: 0, quiet: 0 };
    let incomplete = false;
    for (const id of seen) {
      const release = releases.get(id)!;
      incomplete ||= release.unknown || release.missing;
      for (const child of release.dependencies) seen.add(child);
      if (id === top) continue;
      const state = old.get(`${release.purl}\t${releaseLineOf(release.version)}`);
      if (state === "superseded" || state === "quiet") counts[state]++;
    }
    const { purl, version } = releases.get(top)!;
    const name = decodeURIComponent(purl.slice("pkg:npm/".length));
    return { name, version, dependencies: seen.size - 1, ...counts, incomplete };
  });
  return { sampled: roots.size, rows };
}

export function summarize(rows: readonly Row[]) {
  const count = (test: (row: Row) => boolean) => rows.filter(test).length;
  return {
    resolved: rows.length,
    withDependencies: count((row) => row.dependencies > 0),
    withOldLine: count((row) => row.superseded + row.quiet > 0),
    withSuperseded: count((row) => row.superseded > 0),
    withQuietOnly: count((row) => row.superseded === 0 && row.quiet > 0),
    incomplete: count((row) => row.incomplete),
  };
}

async function main(directory: string) {
  const pin = JSON.parse(await readFile(PIN_FILE, "utf8")) as { crawlRun: string; sha256: string };
  const file = join(directory, "npm.jsonl.gz");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  const sha256 = hash.digest("hex");
  if (sha256 !== pin.sha256) throw new Error(`Not the pinned data: npm.jsonl.gz has SHA-256 ${sha256}`);
  const { run } = JSON.parse(await readFile(join(directory, "state.json"), "utf8")) as { run: string };
  const asOf = run.slice(0, 10);

  const { sampled, rows } = await packageRows(() => readCrawlPackages([file]), asOf);
  await writeFile(ROWS_FILE, gzipSync(rows.map((row) => `${JSON.stringify(row)}\n`).join(""), { level: 9 }));
  const report = metric({
    schemaVersion: "ebb.ecosystem-report.v1",
    asOf,
    revision: capture("git", ["rev-parse", "HEAD"]),
    crawlRun: pin.crawlRun,
    sha256,
    estimate: true,
    sampled,
    ...summarize(rows),
  });
  await writeFile(SUMMARY_FILE, JSON.stringify(report, null, 2) + "\n");
  console.log(report);
}

if (isMain(import.meta.url)) {
  const [directory] = process.argv.slice(2);
  if (!directory) throw new Error("Usage: report <npm crawl directory>");
  await main(directory);
}
