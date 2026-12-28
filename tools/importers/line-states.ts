// Derive the state of every release line from a finished registry crawl.
// Usage: node dist/tools/importers/line-states.js <registry> <state-directory> [--as-of YYYY-MM-DD]
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import { releaseLineOf, type ReleaseLineState } from "../../src/line-states.js";
import { normalizePurl, parsePurl, purlIdentity } from "../../src/purl.js";
import { isMain } from "../process/exec.js";
import type { CrawlRegistry } from "../top-packages/sources.js";
import { isPrerelease, writeRecords, type PackageRecord } from "./registry-crawl.js";

const registries: Record<CrawlRegistry, { type: string; url: (name: string, version: string) => string }> = {
  npm: { type: "npm", url: (name, version) => `https://www.npmjs.com/package/${name}/v/${version}` },
  pypi: { type: "pypi", url: (name, version) => `https://pypi.org/project/${name}/${version}/` },
  rubygems: { type: "gem", url: (name, version) => `https://rubygems.org/gems/${name}/versions/${version}` },
  crates: { type: "cargo", url: (name, version) => `https://crates.io/crates/${name}/${version}` },
  packagist: { type: "composer", url: (name, version) => `https://packagist.org/packages/${name}#${version}` },
  nuget: { type: "nuget", url: (name, version) => `https://www.nuget.org/packages/${name}/${version}` },
};

const parts = (line: string) => line.split(".").map(Number);
const higher = (line: string, than: string) => {
  const [a, b] = [parts(line), parts(than)];
  return a[0]! > b[0]! || (a[0] === b[0] && (a[1] ?? 0) > (b[1] ?? 0));
};

/** Canonical package identity shared by the state and dependency indexes. */
export function crawlPackagePurl(registry: CrawlRegistry, name: string): string {
  const { type } = registries[registry];
  const pageName = type === "npm" ? name.replace(/^@/u, "%40") : name;
  return purlIdentity(parsePurl(normalizePurl(`pkg:${type}/${pageName}`)));
}

/** The states of one package on `asOf`; a line whose activity cannot be dated has none. */
export function lineStates(registry: CrawlRegistry, record: PackageRecord, asOf: string): ReleaseLineState[] {
  const { url } = registries[registry];
  const lines = Object.entries(record.lines ?? {});
  if (!lines.length) return [];
  const purl = crawlPackagePurl(registry, record.name);
  // The same day one year earlier; a release on or before it is a year old.
  const cutoff = `${Number(asOf.slice(0, 4)) - 1}${asOf.slice(4)}`;
  const newest = new Map<string, { date: string; version: string }>();
  const undated = new Set<string>();
  for (const [version, date, yanked] of record.versions ?? []) {
    const line = releaseLineOf(version);
    if (yanked || line === undefined) continue;
    if (date === null) {
      undated.add(line);
      continue;
    }
    const day = new Date(date).toISOString().slice(0, 10);
    if (day > (newest.get(line)?.date ?? "")) newest.set(line, { date: day, version });
  }
  const stable = lines.filter(([, { version }]) => !isPrerelease(registry, version)).map(([line]) => line);
  return lines.flatMap(([line]) => {
    const last = newest.get(line);
    if (!last) return [];
    const recent = last.date > cutoff;
    // An undated release could be the recent one, so the line cannot be called quiet.
    if (!recent && undated.has(line)) return [];
    const state = recent ? "active" : stable.some((other) => higher(other, line)) ? "superseded" : "quiet";
    return [{ purl, line, state, date: last.date, url: url(record.name, last.version), observed: asOf }];
  });
}

/** Write `<registry>.lines.jsonl.gz` beside the crawl output; false when the crawl has not finished once. */
export async function writeLineStates(registry: CrawlRegistry, directory: string, asOf: string): Promise<boolean> {
  const source = join(directory, `${registry}.jsonl.gz`);
  if (!(await stat(source).catch(() => undefined))) return false;
  const input = createInterface({ input: createReadStream(source).pipe(createGunzip()), crlfDelay: Infinity });
  async function* rows() {
    for await (const line of input) yield* lineStates(registry, JSON.parse(line) as PackageRecord, asOf);
  }
  await writeRecords(join(directory, `${registry}.lines.jsonl.gz`), rows());
  return true;
}

if (isMain(import.meta.url)) {
  const [registry, directory] = process.argv.slice(2);
  if (!registry || !Object.hasOwn(registries, registry) || !directory)
    throw new Error("Usage: line-states <registry> <state-directory> [--as-of YYYY-MM-DD]");
  const at = process.argv.indexOf("--as-of");
  const asOf = at < 0 ? new Date().toISOString().slice(0, 10) : process.argv[at + 1]!;
  if (!(await writeLineStates(registry as CrawlRegistry, directory, asOf)))
    console.log(`No finished ${registry} crawl yet.`);
}
