// Usage: npm run bench:dependency-graph -- [directory for the pinned crawl artifacts]
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openDependencyGraph } from "../src/dependency-graph.js";
import { crawlPackagePurl } from "../tools/importers/line-states.js";
import { metric } from "../tools/metrics/header.js";
import { capture } from "../tools/process/exec.js";
import { buildDependencyGraph, readCrawlPackages } from "../tools/release/build-dependency-graph.js";
import { crawlRegistries, type CrawlRegistry } from "../tools/top-packages/sources.js";

const RUN = "52094990224";
const REPOSITORY = "velella-sh/ebb";
const work = resolve(process.argv[2] ?? join(tmpdir(), "ebb-dependency-graph-bench"));
const output = "metrics/dependency-graph/benchmark.json";
const files: string[] = [];
const sha256: Record<string, string> = {};
const queries = new Map<CrawlRegistry, [string, string][]>();
const items = [];
for (const registry of crawlRegistries) {
  const name = `registry-crawl-${registry}`;
  const directory = join(work, name);
  const file = join(directory, `${registry}.jsonl.gz`);
  if (!existsSync(file))
    capture("gh", ["run", "download", RUN, "--repo", REPOSITORY, "--name", name, "--dir", directory]);
  files.push(file);

  const hash = createHash("sha256");
  for await (const bytes of createReadStream(file)) hash.update(bytes as Buffer);
  sha256[registry] = hash.digest("hex");
  const sample: [string, string][] = [];
  queries.set(registry, sample);
  async function* packages() {
    let count = 0;
    for await (const item of readCrawlPackages([file])) {
      const first = Object.entries(item.record.lines ?? {}).find(([, row]) => row.dependencies !== undefined);
      if (first && count++ % 71 === 0) sample.push([crawlPackagePurl(registry, item.record.name), first[0]]);
      yield item;
    }
  }
  const { bytes, packages: packageCount, lines } = await buildDependencyGraph(packages());
  items.push({ registry, packages: packageCount, lines, standaloneBytes: bytes.length });
}

const { bytes, packages, lines } = await buildDependencyGraph(readCrawlPackages(files));
const openedAt = performance.now();
const graph = await openDependencyGraph({ size: bytes.length, read: async (start, length) => bytes.subarray(start, start + length) });
const openMs = Number((performance.now() - openedAt).toFixed(2));
for (const item of items) {
  const times: number[] = [];
  for (const [purl, line] of queries.get(item.registry)!) {
    const start = performance.now();
    const result = await graph.lookup(purl, line);
    times.push((performance.now() - start) * 1000);
    if (!result) throw new Error(`Missing benchmark line ${purl} ${line}`);
  }
  times.sort((a, b) => a - b);
  const percentile = (fraction: number) => times.length ? Number(times[Math.floor(times.length * fraction)]!.toFixed(2)) : null;
  Object.assign(item, { lookups: times.length, medianUs: percentile(0.5), p95Us: percentile(0.95) });
}

const report = metric({
  measuredAt: new Date().toISOString(),
  commit: capture("git", ["rev-parse", "HEAD"]),
  crawl: { run: `https://github.com/${REPOSITORY}/actions/runs/${RUN}`, sha256 },
  machine: { platform: process.platform, arch: process.arch, node: process.version, zlib: process.versions.zlib },
  combined: { bytes: bytes.length, packages, lines, openMs },
  items,
});
await mkdir("metrics/dependency-graph", { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
