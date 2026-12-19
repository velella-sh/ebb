import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isIsoDate, type RegistryV2 } from "../../../src/registry.js";
import { readPublic } from "../../coverage/top-flags.js";
import { NPM_NAME, npmPackageName, registryUrl } from "../npm.js";
import { replacementMention } from "../npm-replacement.js";

export const NPM_SELECTION = "tools/importers/selection/npm-top.json";
export const NPM_LIMIT = 10_000;
const SEEDS = [
  ["curran/npm-top-packages-dataset", "npm-top-10000.csv"],
  ["ConorsCode/open-dependency-risk", "data/packages.json"],
] as const;

export interface RankedPackage {
  name: string;
  rank: number;
  weeklyDownloads: number;
}

export interface NpmSelection {
  seedLists: { url: string; sha256: string }[];
  seedNames: number;
  namesChecked: number;
  downloadNames: number;
  requestedAt: string;
  window: { start: string; end: string };
  packages: RankedPackage[];
}

interface Latest {
  name?: unknown;
  version?: unknown;
  deprecated?: unknown;
  dependencies?: Record<string, unknown>;
  optionalDependencies?: Record<string, unknown>;
}

const sortNames = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function normalizeNames(names: readonly string[]): string[] {
  return [...new Set(names.filter((name) => NPM_NAME.test(name)).map((name) => name.toLowerCase()))].sort(sortNames);
}

export function selectionNames(seeds: readonly string[], manifests: readonly Latest[]): string[] {
  return normalizeNames([
    ...seeds,
    ...manifests.flatMap(({ dependencies, optionalDependencies }) => [
      ...Object.keys(dependencies ?? {}),
      ...Object.keys(optionalDependencies ?? {}),
    ]),
  ]);
}

export function parseSeed(body: string, csv: boolean): string[] {
  if (csv) {
    // The pinned dataset strips newlines from text cells. Its first column holds the npm name.
    const [header, ...lines] = body.replace(/^\uFEFF/u, "").split(/\r?\n/u);
    if (!header || !/^"?name"?,/u.test(header)) throw new Error("Missing npm seed CSV name column.");
    return normalizeNames(lines.map((line) => (line.split(",", 1)[0] ?? "").replace(/^"|"$/gu, "")));
  }
  const rows = JSON.parse(body) as { ecosystem?: unknown; name?: unknown }[];
  if (!Array.isArray(rows)) throw new Error("Missing npm seed JSON rows.");
  return normalizeNames(
    rows.flatMap(({ ecosystem, name }) => (ecosystem === "npm" && typeof name === "string" ? [name] : [])),
  );
}

export function downloadBatches(names: readonly string[]): string[][] {
  const unscoped = names.filter((name) => !name.startsWith("@"));
  const batches: string[][] = [];
  for (let index = 0; index < unscoped.length; index += 100) batches.push(unscoped.slice(index, index + 100));
  return [...batches, ...names.filter((name) => name.startsWith("@")).map((name) => [name])];
}

interface Download {
  package?: unknown;
  downloads?: unknown;
  start?: unknown;
  end?: unknown;
}

export function npmDownloadWeek(row: { start?: unknown; end?: unknown }): NpmSelection["window"] {
  const { start, end } = row;
  if (
    typeof start !== "string" ||
    typeof end !== "string" ||
    !isIsoDate(start) ||
    !isIsoDate(end) ||
    Date.parse(end) - Date.parse(start) !== 6 * 86_400_000
  ) {
    throw new Error("Expected an inclusive seven-day npm download window.");
  }
  return { start, end };
}

export function rankDownloads(batches: readonly { names: string[]; body: string }[], limit = NPM_LIMIT) {
  const counts = new Map<string, number>();
  let window: NpmSelection["window"] | undefined;
  for (const { names, body } of batches) {
    const response = JSON.parse(body) as Record<string, Download | null>;
    const rows = names.length === 1 && "package" in response ? { [names[0]!]: response as Download } : response;
    if (Object.keys(rows).length !== names.length || names.some((name) => !Object.hasOwn(rows, name))) {
      throw new Error("Incomplete npm download batch.");
    }
    for (const [name, row] of Object.entries(rows)) {
      if (row === null) continue;
      if (
        !row ||
        typeof row.package !== "string" ||
        row.package.toLowerCase() !== name.toLowerCase() ||
        !names.includes(name.toLowerCase()) ||
        typeof row.downloads !== "number" ||
        !Number.isSafeInteger(row.downloads) ||
        row.downloads < 0
      )
        throw new Error(`Invalid npm download entry for ${name}.`);
      const week = npmDownloadWeek(row);
      if (window && (window.start !== week.start || window.end !== week.end))
        throw new Error("The npm download window changed during the scan.");
      window ??= week;
      const key = name.toLowerCase();
      if (counts.has(key)) throw new Error(`Repeated download entry for ${key}.`);
      counts.set(key, row.downloads);
    }
  }
  if ((!window && limit !== 0) || counts.size < limit)
    throw new Error(`Only ${counts.size} packages had download figures; need ${limit}.`);
  const packages = [...counts]
    .sort(([a, first], [b, second]) => second - first || sortNames(a, b))
    .slice(0, limit || undefined)
    .map(([name, weeklyDownloads], index) => ({ name, rank: index + 1, weeklyDownloads }));
  return { window, downloadNames: counts.size, packages };
}

export function validateSelection(selection: NpmSelection, limit = NPM_LIMIT): void {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Expected a positive npm selection limit.");
  npmDownloadWeek(selection.window);
  if (
    !isIsoDate(selection.requestedAt) ||
    selection.seedLists.length === 0 ||
    selection.seedLists.some(
      ({ url, sha256 }) => !/^https:\/\/raw\.githubusercontent\.com\//u.test(url) || !/^[\da-f]{64}$/u.test(sha256),
    ) ||
    !Number.isSafeInteger(selection.namesChecked) ||
    !Number.isSafeInteger(selection.downloadNames) ||
    !Number.isSafeInteger(selection.seedNames) ||
    selection.seedNames < 1 ||
    selection.seedNames > selection.namesChecked ||
    selection.downloadNames < selection.packages.length ||
    selection.downloadNames > selection.namesChecked
  )
    throw new Error("Invalid npm selection provenance.");
  const { packages } = selection;
  if (packages.length !== limit || new Set(packages.map(({ name }) => name)).size !== packages.length)
    throw new Error(`Expected exactly ${limit} distinct npm packages.`);
  for (const [index, entry] of packages.entries()) {
    const previous = packages[index - 1];
    if (
      entry.rank !== index + 1 ||
      !NPM_NAME.test(entry.name) ||
      entry.name !== entry.name.toLowerCase() ||
      !Number.isSafeInteger(entry.weeklyDownloads) ||
      entry.weeklyDownloads < 0 ||
      (previous &&
        (previous.weeklyDownloads < entry.weeklyDownloads ||
          (previous.weeklyDownloads === entry.weeklyDownloads && sortNames(previous.name, entry.name) >= 0)))
    )
      throw new Error(`Invalid npm selection row ${index + 1}.`);
  }
}

// Up to eight new requests per second, with retry/backoff owned by readPublic.
async function mapPublic<T, R>(
  items: readonly T[],
  read: (item: T) => Promise<R>,
  concurrency = 4,
  intervalMs = 500,
  networkCalls?: () => number,
): Promise<R[]> {
  const results: R[] = [];
  for (let index = 0; index < items.length; index += concurrency) {
    const before = networkCalls?.() ?? 0;
    const batch = await Promise.all(items.slice(index, index + concurrency).map(read));
    results.push(...batch);
    if (!networkCalls || networkCalls() > before) await delay(intervalMs);
  }
  return results;
}

async function seedSnapshot(read: typeof readPublic, repo: string, file: string) {
  const api = `https://api.github.com/repos/${repo}/commits?path=${file}&per_page=1`;
  const [{ sha } = {}] = JSON.parse((await read(api)).body) as { sha?: string }[];
  if (!sha || !/^[\da-f]{40}$/u.test(sha)) throw new Error(`Invalid seed revision at ${api}.`);
  const url = `https://raw.githubusercontent.com/${repo}/${sha}/${file}`;
  const { body } = await read(url);
  return {
    url,
    sha256: createHash("sha256").update(body).digest("hex"),
    names: parseSeed(body, file.endsWith(".csv")),
  };
}

async function latestManifest(read: typeof readPublic, name: string): Promise<Latest> {
  const url = registryUrl(name);
  const response = await read(url, undefined, true);
  if (response.status === 404) return {};
  const latest = JSON.parse(response.body) as Latest;
  if (typeof latest.name !== "string" || latest.name.toLowerCase() !== name || typeof latest.version !== "string")
    throw new Error(`Unexpected latest manifest at ${url}.`);
  return latest;
}

/** Freeze a ranking run across retries, including null responses for removed packages. */
export async function rankingCheckpoint(directory: string, upstream: typeof readPublic): Promise<typeof readPublic> {
  await mkdir(directory, { recursive: true });
  return async (url, accept, allowMissing) => {
    const file = join(directory, createHash("sha256").update(url).digest("hex"));
    const cached = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (cached !== undefined) return JSON.parse(cached) as Awaited<ReturnType<typeof readPublic>>;
    const response = await upstream(url, accept, allowMissing);
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(response));
    await rename(temporary, file);
    return response;
  };
}

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: { out: { type: "string" }, cache: { type: "string" }, limit: { type: "string" } },
  });
  const limit = Number(values.limit ?? NPM_LIMIT);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Pass a positive integer to --limit.");
  let fetches = 0;
  const upstream: typeof readPublic = (...input) => {
    fetches++;
    return readPublic(...input);
  };
  const read = values.cache ? await rankingCheckpoint(values.cache, upstream) : upstream;
  const downloads = "https://api.npmjs.org/downloads/point";
  const week = await read(`${downloads}/last-week`);
  const requestedAt = week.fetchedAt.slice(0, 10);
  const window = npmDownloadWeek(JSON.parse(week.body));
  const period = `${window.start}:${window.end}`;
  const lists = await Promise.all(SEEDS.map(([repo, file]) => seedSnapshot(read, repo, file)));
  const seeds = normalizeNames(lists.flatMap(({ names }) => names));
  const latest = await mapPublic(
    seeds,
    (name) => latestManifest(read, name),
    4,
    500,
    () => fetches,
  );
  const names = selectionNames(seeds, latest);
  const batches = await mapPublic(
    downloadBatches(names),
    async (group) => {
      const path = group.map((name) => encodeURIComponent(name).replace(/%40/gu, "@").replace(/%2F/gu, "/")).join(",");
      const response = await read(`${downloads}/${period}/${path}`, undefined, group.length === 1);
      return { names: group, body: response.status === 404 ? JSON.stringify({ [group[0]!]: null }) : response.body };
    },
    2,
    1000,
    () => fetches,
  );
  const result = rankDownloads(batches, limit);
  if (result.window?.start !== window.start || result.window.end !== window.end) {
    throw new Error("npm download counts did not match the pinned window.");
  }
  const byName = new Map(seeds.map((name, index) => [name, latest[index]!]));
  const unseen = result.packages.filter(({ name }) => !byName.has(name));
  const additional = await mapPublic(
    unseen,
    ({ name }) => latestManifest(read, name),
    4,
    500,
    () => fetches,
  );
  for (const [index, { name }] of unseen.entries()) byName.set(name, additional[index]!);
  const flags = result.packages.filter(({ name }) => {
    const message = byName.get(name)?.deprecated;
    return typeof message === "string" && message.trim() !== "";
  });
  const existing = JSON.parse(await readFile("registry/npm.json", "utf8")) as RegistryV2;
  const rules = new Set(
    existing.rules.filter(({ event }) => event === "deprecated").map((rule) => npmPackageName(rule.purl)),
  );
  const selection = {
    seedLists: lists.map(({ url, sha256 }) => ({ url, sha256 })),
    seedNames: seeds.length,
    namesChecked: names.length,
    requestedAt,
    ...result,
    window,
  };
  validateSelection(selection, limit);
  await writeFile(values.out ?? NPM_SELECTION, JSON.stringify(selection, null, 2) + "\n");
  console.log(
    `Read ${names.length} candidate names; ${result.downloadNames} had download figures. ${flags.length} deprecated at latest; ${flags.filter(({ name }) => rules.has(name)).length} with existing npm rule; ${flags.filter(({ name }) => replacementMention(String(byName.get(name)?.deprecated), name)).length} messages name a candidate package.`,
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
