// Usage: node dist/tools/release/build-dependency-graph.js [--history] --out <file> <registry>.jsonl.gz...
import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip, deflateSync } from "node:zlib";
import {
  dependencyGraphLimits as limits,
  type DependencyRelease,
  isDependencyHistory,
  isDependencyRecord,
} from "../../src/dependency-graph.js";
import { releaseLineOf } from "../../src/line-states.js";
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

function publicationDay(date: string | null) {
  if (date === null || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/iu.test(date))
    return null;
  const utc = date.length === 10 || /(?:Z|[+-]\d{2}:?\d{2})$/iu.test(date) ? date : `${date}Z`;
  const instant = Date.parse(utc);
  const day = Number.isFinite(instant) ? new Date(instant).toISOString().slice(0, 10) : null;
  return day?.length === 10 ? day : null;
}

export function historicalReleases(record: PackageRecord, purl: string, lines: string[]) {
  const history = new Map<string, DependencyRelease[]>();
  if (!/^pkg:(npm|pypi|cargo)\//u.test(purl) || !record.versions) return history;
  const indexed = new Set(lines);
  const versions = new Set<string>();
  for (const [version, date, yanked] of record.versions) {
    if (yanked || versions.has(version)) continue;
    versions.add(version);
    const line = releaseLineOf(version);
    const key = line && indexed.has(line) ? line : lines[0]!;
    const recorded = Object.hasOwn(record.resolution ?? {}, version) ? record.resolution?.[version] : undefined;
    const selected = line === undefined ? undefined : record.lines?.[line];
    const legacy = selected?.version === version ? selected.dependencies : undefined;
    const omissions =
      recorded?.omissions ??
      (!recorded && legacy != null && purl.startsWith("pkg:npm/")
        ? ([["", "historical-dependency-kinds-unavailable"]] as const)
        : undefined);
    const entry: DependencyRelease = {
      version,
      published: publicationDay(date),
      requirements: stableRequirements(
        recorded ? recorded.requirements : purl.startsWith("pkg:cargo/") ? null : (legacy ?? null),
      ) as DependencyRelease["requirements"],
      ...(recorded?.cargo && {
        cargo: {
          features: stableRequirements(recorded.cargo.features) as typeof recorded.cargo.features,
          dependencies: recorded.cargo.dependencies,
        },
      }),
      ...(omissions?.length && {
        omissions: [...omissions].sort(([a, ar], [b, br]) => compareText(a, b) || compareText(ar, br)),
      }),
    };
    const catalog = history.get(key) ?? [];
    catalog.push(entry);
    history.set(key, catalog);
  }
  for (const catalog of history.values()) catalog.sort((a, b) => compareText(a.version, b.version));
  return history;
}

function compareText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export async function buildDependencyGraph(
  packages: AsyncIterable<{ registry: CrawlRegistry; record: PackageRecord }>,
  blockBytes = BLOCK_BYTES,
  includeHistory = false,
): Promise<{ bytes: Buffer; packages: number; lines: number }> {
  const byKey = new Map<string, { checked: string; entry: string }>();
  const purls = new Set<string>();
  for await (const { registry, record } of packages) {
    const lines = Object.entries(record.lines ?? {}).filter(([, { dependencies }]) => dependencies !== undefined);
    if (!lines.length) continue;
    const purl = crawlPackagePurl(registry, record.name);
    const history = includeHistory ? historicalReleases(record, purl, lines.map(([line]) => line).sort()) : undefined;
    for (const [line, { version, dependencies }] of lines) {
      const key = `${purl}\t${line}`;
      if (!isDependencyRecord(key, version, dependencies))
        throw new Error(`Invalid dependency record for ${purl} line ${line}`);
      const catalog = history?.get(line);
      if (catalog && !isDependencyHistory(catalog)) throw new Error(`Invalid release history for ${purl}`);
      const encode = (releases?: DependencyRelease[]) =>
        JSON.stringify([key, version, stableRequirements(dependencies), ...(releases ? [releases] : [])]);
      let entry = encode(catalog);
      // shortcut: a catalog too large for one block keeps versions and dates only; split catalogs need a new format.
      if (catalog && Buffer.byteLength(entry) + 2 > limits.raw)
        entry = encode(catalog.map(({ cargo: _, ...release }) => release));
      if (catalog && Buffer.byteLength(entry) + 2 > limits.raw)
        entry = encode(catalog.map(({ version, published }) => ({ version, published, requirements: null })));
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
    const compressed = deflateSync(`[${records.join(",")}]`, { level: includeHistory ? 6 : 9 });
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
  header[5] = includeHistory ? 1 : 0;
  header.writeUInt32BE(compressed.length, 8);
  const length = header.length + compressed.length + blocks.reduce((sum, block) => sum + block.length, 0);
  if (length > (includeHistory ? limits.historyFile : limits.file))
    throw new Error(`The dependency graph is too large (${length} bytes)`);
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
  const args = process.argv.slice(2);
  const history = args[0] === "--history";
  const [flag, out, ...files] = history ? args.slice(1) : args;
  if (flag !== "--out" || !out || !files.length)
    throw new Error("Usage: build-dependency-graph [--history] --out <file> <registry>.jsonl.gz...");
  const { bytes } = await buildDependencyGraph(
    readCrawlPackages(files),
    history ? 3 * BLOCK_BYTES : BLOCK_BYTES,
    history,
  );
  await writeFile(out, bytes);
  console.log(`${out}: ${bytes.length} bytes`);
}
