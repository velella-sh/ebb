// Usage: node dist/tools/release/build-dependency-graph.js --out <file> <registry>.jsonl.gz...
import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip, deflateSync } from "node:zlib";
import { dependencyGraphLimits as limits, isDependencyRecord } from "../../src/dependency-graph.js";
import { crawlPackagePurl } from "../importers/line-states.js";
import type { PackageRecord } from "../importers/registry-crawl.js";
import { isMain } from "../process/exec.js";
import { crawlRegistries, type CrawlRegistry } from "../top-packages/sources.js";

const BLOCK_BYTES = 32 * 1024;

function stableRequirements(value: unknown): unknown {
  if (Array.isArray(value)) return value;
  if (typeof value !== "object" || value === null) return value;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(entries.map(([key, item]) => [key, stableRequirements(item)]));
}

export async function buildDependencyGraph(
  packages: AsyncIterable<{ registry: CrawlRegistry; record: PackageRecord }>,
  blockBytes = BLOCK_BYTES,
): Promise<{ bytes: Buffer; packages: number; lines: number }> {
  const byKey = new Map<string, { checked: string; entry: string }>();
  const purls = new Set<string>();
  for await (const { registry, record } of packages) {
    const lines = Object.entries(record.lines ?? {});
    if (!lines.length) continue;
    const purl = crawlPackagePurl(registry, record.name);
    for (const [line, { version, dependencies }] of lines) {
      if (dependencies === undefined) continue;
      const key = `${purl}\t${line}`;
      if (!isDependencyRecord(key, version, dependencies))
        throw new Error(`Invalid dependency record for ${purl} line ${line}`);
      const entry = JSON.stringify([key, version, stableRequirements(dependencies)]);
      const prior = byKey.get(key);
      if (!prior || record.checked > prior.checked || (record.checked === prior.checked && entry > prior.entry))
        byKey.set(key, { checked: record.checked, entry });
      purls.add(purl);
    }
  }

  const blocks: Buffer[] = [];
  const directory: [string, number, number][] = [];
  let records: string[] = [];
  let size = 2;
  let first = "";
  function flush() {
    if (!records.length) return;
    if (size > limits.raw) throw new Error(`Block at ${first} is too large`);
    const compressed = deflateSync(`[${records.join(",")}]`, { level: 9 });
    if (compressed.length > limits.compressed) throw new Error(`Compressed block at ${first} is too large`);
    blocks.push(compressed);
    directory.push([first, compressed.length, size]);
    records = [];
    size = 2;
  }
  for (const key of [...byKey.keys()].sort()) {
    const { entry } = byKey.get(key)!;
    const bytes = Buffer.byteLength(entry);
    if (size + bytes + 1 > blockBytes) flush();
    if (!records.length) first = key;
    size += bytes + (records.length ? 1 : 0);
    records.push(entry);
  }
  flush();

  const raw = JSON.stringify({ blocks: directory });
  if (Buffer.byteLength(raw) > limits.raw) throw new Error("The dependency graph directory is too large");
  const compressed = deflateSync(raw, { level: 9 });
  if (compressed.length > limits.compressed) throw new Error("The compressed dependency graph directory is too large");
  const header = Buffer.alloc(limits.header);
  header.write("EBDG");
  header[4] = 1;
  header.writeUInt32BE(compressed.length, 8);
  const length = header.length + compressed.length + blocks.reduce((sum, block) => sum + block.length, 0);
  if (length > limits.file) throw new Error("The dependency graph is too large");
  header.writeUInt32BE(length, 12);
  return { bytes: Buffer.concat([header, compressed, ...blocks], length), packages: purls.size, lines: byKey.size };
}

export async function* readCrawlPackages(files: readonly string[]) {
  for (const file of files) {
    const registry = basename(file).slice(0, -".jsonl.gz".length);
    if (!file.endsWith(".jsonl.gz") || !crawlRegistries.some((name) => name === registry))
      throw new Error(`Unknown dependency crawl input: ${file}`);
    const stream = createReadStream(file);
    const gunzip = createGunzip();
    stream.on("error", (error) => gunzip.destroy(error));
    const input = createInterface({ input: stream.pipe(gunzip), crlfDelay: Infinity });
    try {
      for await (const line of input)
        yield { registry: registry as CrawlRegistry, record: JSON.parse(line) as PackageRecord };
    } finally {
      input.close();
      stream.destroy();
      gunzip.destroy();
    }
  }
}

if (isMain(import.meta.url)) {
  const [flag, out, ...files] = process.argv.slice(2);
  if (flag !== "--out" || !out || !files.length)
    throw new Error("Usage: build-dependency-graph --out <file> <registry>.jsonl.gz...");
  const { bytes } = await buildDependencyGraph(readCrawlPackages(files));
  await writeFile(out, bytes);
  console.log(`${out}: ${bytes.length} bytes`);
}
