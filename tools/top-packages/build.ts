// Build the versioned top-package cohort from the rankings accepted in docs/registry-crawl.md.
// Usage: node dist/tools/top-packages/build.js <download-directory> [output]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { NPM_NAME } from "../importers/npm.js";
import { normalizeProject } from "../importers/pypi.js";
import { isoDate } from "../importers/canonical.js";
import { isMain } from "../process/exec.js";
import { copyRows, csvFile, download } from "./dumps.js";
import { COHORT_PATH, crawlRegistries, crawlSources, type CrawlRegistry } from "./sources.js";

const NPM_COUNTS_VERSION = "2.20260901.0";
const ZENODO_RECORD = "24709135";
const RUBYGEMS_DUMP =
  "https://rubygems-dumps.s3.us-west-2.amazonaws.com/production/public_postgresql/2026.12.21.21.21.02/public_postgresql.tar";

/** Highest count first, then name, so equal counts never depend on input order. */
export function rankNames(counts: Iterable<readonly [string, number]>, limit: number): string[] {
  const rows = [...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0));
  if (rows.length < limit) throw new Error(`The ranking supplies ${rows.length} packages; expected ${limit}.`);
  return rows.slice(0, limit).map(([name]) => name);
}

/** Extract the wanted members with the system tar, which streams multi-gigabyte dumps. */
function extract(archive: string, directory: string, members: string[]): void {
  execFileSync("tar", ["-xf", archive, "-C", directory, ...members], { stdio: "inherit" });
}

export async function rubygemsDump(archive: string, directory: string): Promise<string> {
  const member = "public_postgresql/databases/PostgreSQL.sql.gz";
  extract(archive, directory, [member]);
  return join(directory, member);
}

/** Returns the directory holding the CSV tables of a crates.io dump. */
export async function cratesDump(archive: string, directory: string): Promise<string> {
  // Daily download history is gigabytes the ranking and crawl never read.
  extract(archive, directory, ["--exclude=*/version_downloads.csv"]);
  const root = (await readdir(directory)).filter((name) => /^\d{4}-\d{2}-\d{2}-\d{6}$/u.test(name)).sort();
  if (!root.length) throw new Error("The crates.io dump holds no dated directory.");
  return join(directory, root.at(-1)!, "data");
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

async function cached(directory: string, name: string, url: string): Promise<string> {
  const file = join(directory, name);
  if (!(await stat(file).catch(() => undefined))) await download(url, file);
  return file;
}

async function rubygemsRanking(dump: string): Promise<[string, number][]> {
  const names = new Map<string, string>();
  const downloads = new Map<string, number>();
  for await (const [table, row] of copyRows(dump, ["rubygems", "gem_downloads"]))
    if (table === "rubygems") names.set(row.id!, row.name!);
    else if (row.version_id === "0") downloads.set(row.rubygem_id!, Number(row.count));
  return [...names].map(([id, name]) => [name, downloads.get(id) ?? 0]);
}

async function cratesRanking(data: string): Promise<[string, number][]> {
  const downloads = new Map<string, number>();
  for await (const row of csvFile(join(data, "crate_downloads.csv")))
    downloads.set(row.crate_id!, Number(row.downloads));
  const rows: [string, number][] = [];
  for await (const row of csvFile(join(data, "crates.csv"))) rows.push([row.name!, downloads.get(row.id!) ?? 0]);
  return rows;
}

async function main(directory: string, output = COHORT_PATH) {
  await mkdir(directory, { recursive: true });
  const names = {} as Record<CrawlRegistry, string[]>;
  const inputs: { registry: CrawlRegistry; url: string; sha256: string }[] = [];
  const input = async (registry: CrawlRegistry, file: string, url: string) => {
    inputs.push({ registry, url, sha256: await sha256(file) });
    return file;
  };

  const npmUrl = `https://registry.npmjs.org/download-counts/-/download-counts-${NPM_COUNTS_VERSION}.tgz`;
  const npm = await input("npm", await cached(directory, "download-counts.tgz", npmUrl), npmUrl);
  const counts = JSON.parse(
    execFileSync("tar", ["-xOf", npm, "package/counts.json"], { maxBuffer: 1024 ** 3 }).toString("utf8"),
  ) as Record<string, number>;
  names.npm = rankNames(
    Object.entries(counts).filter(([name]) => NPM_NAME.test(name) && name === name.toLowerCase()),
    crawlSources.npm.target,
  );

  const pypiUrl = `https://zenodo.org/api/records/${ZENODO_RECORD}/files/hugovk/top-pypi-packages-2026.12.zip/content`;
  const pypi = await input("pypi", await cached(directory, "top-pypi.zip", pypiUrl), pypiUrl);
  const { rows } = JSON.parse(
    execFileSync("unzip", ["-p", pypi, "*/top-pypi-packages.min.json"], { maxBuffer: 1024 ** 2 * 64 }).toString("utf8"),
  ) as { rows: { project: string; download_count: number }[] };
  names.pypi = rankNames(
    new Map(rows.map(({ project, download_count }) => [normalizeProject(project), download_count])),
    crawlSources.pypi.target,
  );

  const gems = await input("rubygems", await cached(directory, "rubygems.tar", RUBYGEMS_DUMP), RUBYGEMS_DUMP);
  names.rubygems = rankNames(await rubygemsRanking(await rubygemsDump(gems, directory)), crawlSources.rubygems.target);

  const cratesUrl = crawlSources.crates.metadata;
  const crates = await input("crates", await cached(directory, "crates.tar.gz", cratesUrl), cratesUrl);
  names.crates = rankNames(await cratesRanking(await cratesDump(crates, directory)), crawlSources.crates.target);

  // Packagist and NuGet already have committed rankings, refreshed by their selection workflows.
  for (const registry of ["packagist", "nuget"] as const) {
    const path = `tools/importers/selection/${registry}-top.json`;
    const selection = JSON.parse(await readFile(path, "utf8")) as { names?: string[]; packages?: { id: string }[] };
    await input(registry, path, path);
    const ranked = selection.names ?? selection.packages!.map(({ id }) => id);
    if (ranked.length < crawlSources[registry].target) throw new Error(`${path} supplies ${ranked.length} packages.`);
    names[registry] = ranked.slice(0, crawlSources[registry].target);
  }

  const cohort = {
    schemaVersion: "ebb.top-packages.v1",
    measuredAt: isoDate(new Date()),
    commit: null,
    inputs,
    registries: Object.fromEntries(crawlRegistries.map((registry) => [registry, names[registry]])),
  };
  await writeFile(output, gzipSync(`${JSON.stringify(cohort)}\n`, { level: 9 }));
}

if (isMain(import.meta.url)) {
  const [directory, output] = process.argv.slice(2);
  if (!directory) throw new Error("Usage: build.js <download-directory> [output]");
  await main(directory, output);
}
