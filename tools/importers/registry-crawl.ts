import type { DependencyRelease } from "../../src/dependency-graph.js";
// Resumable crawl of the top-package cohort: publication dates, abandonment markers and per-line dependencies.
// Usage: node dist/tools/importers/registry-crawl.js <registry> <state-directory> [--max-minutes N] [--limit N]
import { createReadStream, createWriteStream } from "node:fs";
import { appendFile, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip, gunzipSync } from "node:zlib";
import { releaseLineOf } from "../../src/line-states.js";
import { versionScheme } from "../../src/vers.js";
import { isMain } from "../process/exec.js";
import { cratesDump, rubygemsDump } from "../top-packages/build.js";
import { copyRows, csvFile, download, latestDump } from "../top-packages/dumps.js";
import { COHORT_PATH, CRAWL_USER_AGENT, crawlSources, type CrawlRegistry } from "../top-packages/sources.js";
import { httpTransport, retryHttp, retrySeconds } from "./kit/http.js";
import { writeCache, readCache } from "./kit/cache.js";
import { pageItems, registrationUrl, type RegistrationPage } from "./nuget-deprecation.js";
import { normalizeProject } from "./pypi.js";
import { ImporterError, type ImporterContext } from "./types.js";

type ResolutionMetadata = Pick<DependencyRelease, "requirements" | "omissions" | "cargo">;

export interface PackageRecord {
  name: string;
  /** Start of the run that read this record, so an interrupted and resumed run writes the same bytes. */
  checked: string;
  missing?: true;
  modified?: string;
  marker?: { kind: "deprecated" | "inactive" | "archived" | "abandoned" | "yanked"; replacement?: string };
  /** Version and publication date (`null` when the registry gives none), then `true` for a yanked release. */
  versions?: [string, string | null, true?][];
  /** The newest release of each line (major, or minor below 1.0) and what it depends on. */
  lines?: Record<string, { version: string; dependencies: unknown }>;
  /** Historical runtime requirements available in the registry response. */
  resolution?: Record<string, ResolutionMetadata>;
}

interface State {
  run: string;
  cursor?: string | number | undefined;
  stale: string[];
  done: boolean;
  historicalDependencies?: true;
}

export interface CrawlOptions {
  now?: Date;
  request?: typeof fetch;
  wait?: (ms: number) => Promise<unknown>;
  /** Stop cleanly before this many packages or this time; the next call resumes. */
  limit?: number;
  deadline?: number;
}

type Release = { version: string; date: string | null; yanked?: boolean };

const schemes: Record<CrawlRegistry, string> = {
  npm: "npm",
  pypi: "pypi",
  rubygems: "gem",
  crates: "cargo",
  packagist: "composer",
  nuget: "nuget",
};

export function isPrerelease(registry: CrawlRegistry, version: string): boolean {
  const plain = version.split("+", 1)[0]!;
  if (registry === "pypi") return /\d[._-]?(?:a|b|c|rc|alpha|beta|pre|preview|dev)\.?\d*/iu.test(plain);
  if (registry === "rubygems") return /[a-z]/iu.test(plain);
  return plain.includes("-");
}

/** Newest version of each release line; a line with only prereleases keeps its newest prerelease. */
export function releaseLines(registry: CrawlRegistry, releases: readonly Release[]): Map<string, string> {
  const compare = versionScheme(schemes[registry])!.compare;
  const lines = new Map<string, string>();
  for (const { version, yanked } of releases) {
    const line = releaseLineOf(version);
    if (yanked || line === undefined) continue;
    try {
      compare(version, version);
    } catch {
      continue; // A version the scheme cannot order names no line.
    }
    const prior = lines.get(line);
    const rank =
      prior === undefined ? 1 : Number(isPrerelease(registry, prior)) - Number(isPrerelease(registry, version));
    if (rank > 0 || (rank === 0 && compare(version, prior!) > 0)) lines.set(line, version);
  }
  return lines;
}

export function record(
  registry: CrawlRegistry,
  name: string,
  checked: string,
  releases: readonly Release[],
  dependencies: (version: string) => unknown,
): PackageRecord {
  return {
    name,
    checked,
    versions: releases.map(({ version, date, yanked }) => (yanked ? [version, date, true] : [version, date])),
    lines: Object.fromEntries(
      [...releaseLines(registry, releases)].map(([line, version]) => [
        line,
        { version, dependencies: dependencies(version) },
      ]),
    ),
  };
}

/** npm asks for five minutes between two reads of a very large package, which a crawl has time to wait out. */
const MAX_WAIT_SECONDS = 600;

export function client(registry: CrawlRegistry, options: CrawlOptions) {
  const transport = httpTransport({
    request: options.request,
    ...(options.wait && { wait: options.wait }),
    spacing: () => 1000 / crawlSources[registry].requestsPerSecond,
    maxWaitSeconds: MAX_WAIT_SECONDS,
  });
  return async function get(url: string, headers: Record<string, string> = {}) {
    const { response, body } = await retryHttp(
      () =>
        transport.read(
          url,
          { headers: { "user-agent": CRAWL_USER_AGENT, accept: "application/json", ...headers } },
          60_000,
          true,
        ),
      { attempts: 3, wait: transport.wait, maxWaitSeconds: MAX_WAIT_SECONDS },
    );
    // A long cooldown stops the run. A shorter 429 that outlasts the retries fails this package only.
    if (response.status === 429 && retrySeconds(response.headers.get("retry-after"), 0) > MAX_WAIT_SECONDS)
      throw new ImporterError(`Registry crawl paused: HTTP 429 from ${url}.`);
    if (!response.ok && response.status !== 404 && response.status !== 304) {
      const after = response.headers.get("retry-after");
      throw new Error(`GET ${url} failed: HTTP ${response.status}${after ? `, retry-after ${after}` : ""}`);
    }
    return { status: response.status, body, modified: response.headers.get("last-modified") };
  };
}

type Get = ReturnType<typeof client>;

async function json<T>(get: Get, url: string, headers?: Record<string, string>): Promise<T> {
  const response = await get(url, headers);
  if (response.status !== 200) throw new Error(`GET ${url} failed: HTTP ${response.status}`);
  return JSON.parse(response.body) as T;
}

/** The names a registry reports as changed since the cursor, and the next cursor. */
async function changes(
  registry: CrawlRegistry,
  get: Get,
  cohort: readonly string[],
  cursor: State["cursor"],
): Promise<{ stale: string[]; cursor?: State["cursor"] }> {
  const wanted = new Map(cohort.map((name) => [name.toLowerCase(), name]));
  const stale = new Set<string>();
  const mark = (name: string) => {
    const known = wanted.get(name.toLowerCase());
    if (known !== undefined) stale.add(known);
  };
  let next = cursor;
  if (registry === "npm") {
    const feed = "https://replicate.npmjs.com";
    const { update_seq } = await json<{ update_seq: number }>(get, feed);
    if (!Number.isSafeInteger(update_seq)) throw new Error("Invalid npm replication watermark.");
    for (let since = Number(cursor ?? update_seq); since < update_seq; ) {
      const page = await json<{ results: { id: string }[]; last_seq: number }>(
        get,
        `${feed}/_changes?since=${since}&limit=10000`,
      );
      for (const { id } of page.results) mark(id);
      if (page.results.length < 10_000) break;
      if (!(page.last_seq > since)) throw new Error("The npm change feed did not advance.");
      since = page.last_seq;
    }
    next = update_seq;
  } else if (registry === "pypi") {
    const index = await json<{
      meta: { "_last-serial": number };
      projects: { name: string; "_last-serial": number }[];
    }>(get, "https://pypi.org/simple/", { accept: "application/vnd.pypi.simple.v1+json" });
    if (cursor !== undefined)
      for (const project of index.projects)
        if (project["_last-serial"] > Number(cursor)) mark(normalizeProject(project.name));
    next = index.meta["_last-serial"];
  } else if (registry === "nuget") {
    type Page = { "@id": string; commitTimeStamp: string };
    const catalog = await json<{ commitTimeStamp: string; items: Page[] }>(
      get,
      "https://api.nuget.org/v3/catalog0/index.json",
    );
    if (cursor !== undefined)
      for (const page of catalog.items.filter((item) => item.commitTimeStamp > String(cursor)))
        for (const item of (await json<{ items: { "nuget:id": string; commitTimeStamp: string }[] }>(get, page["@id"]))
          .items)
          if (item.commitTimeStamp > String(cursor)) mark(item["nuget:id"]);
    next = catalog.commitTimeStamp;
  } else if (registry === "packagist") {
    // The change log covers one day, so a weekly run revalidates every file with If-Modified-Since.
    if (cursor !== undefined) return { stale: [...cohort], cursor };
    next = 1;
  }
  return { stale: [...stale], cursor: next };
}

async function npmPackage(get: Get, name: string, checked: string): Promise<PackageRecord> {
  const response = await get(`https://registry.npmjs.org/${name.replaceAll("/", "%2F")}`);
  if (response.status === 404) return { name, checked, missing: true };
  const body = JSON.parse(response.body) as {
    "dist-tags"?: { latest?: string };
    time?: Record<string, string>;
    versions?: Record<
      string,
      {
        dependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
        peerDependencies?: Record<string, string>;
        deprecated?: string;
      }
    >;
  };
  const versions = body.versions ?? {};
  const releases = Object.keys(versions).map((version) => ({ version, date: body.time?.[version] ?? null }));
  const result = record("npm", name, checked, releases, (version) => versions[version]?.dependencies ?? {});
  result.resolution = Object.fromEntries(
    Object.entries(versions).map(([version, metadata]) => {
      const optional = metadata.optionalDependencies ?? {};
      const peers = metadata.peerDependencies ?? {};
      const requirements = Object.fromEntries(
        Object.entries(metadata.dependencies ?? {}).filter(([dependency]) => !Object.hasOwn(optional, dependency)),
      );
      const omissions = [
        ...Object.entries(optional).map(([dependency, range]) => [`${dependency} ${range}`, "npm-optional"] as const),
        ...Object.entries(peers).map(([dependency, range]) => [`${dependency} ${range}`, "npm-peer"] as const),
      ];
      return [version, { requirements, ...(omissions.length && { omissions }) }];
    }),
  );
  if (versions[body["dist-tags"]?.latest ?? ""]?.deprecated) result.marker = { kind: "deprecated" };
  return result;
}

async function pypiPackage(get: Get, name: string, checked: string, prior?: PackageRecord): Promise<PackageRecord> {
  const root = `https://pypi.org/pypi/${name}`;
  const response = await get(`${root}/json`);
  if (response.status === 404) return { name, checked, missing: true };
  type Info = { version?: string; classifiers?: string[]; requires_dist?: string[] | null };
  const body = JSON.parse(response.body) as {
    info: Info;
    releases: Record<string, { upload_time_iso_8601?: string; yanked?: boolean }[]>;
  };
  const releases = Object.entries(body.releases)
    .filter(([, files]) => files.length > 0)
    .map(([version, files]) => ({
      version,
      date: files.flatMap((file) => file.upload_time_iso_8601 ?? []).sort()[0] ?? null,
      yanked: files.every((file) => file.yanked),
    }));
  const known = new Map<string, unknown>(
    Object.entries(prior?.resolution ?? {}).map(([version, { requirements }]) => [version, requirements]),
  );
  for (const { version, dependencies } of Object.values(prior?.lines ?? {}))
    if (dependencies !== undefined && !known.has(version)) known.set(version, dependencies);
  if (body.info.version) known.set(body.info.version, body.info.requires_dist ?? []);
  // Only the newest release's requirements come with the project; every other line needs one request.
  for (const version of releaseLines("pypi", releases).values())
    if (!known.has(version)) {
      const release = await json<{ info: Info }>(get, `${root}/${encodeURIComponent(version)}/json`);
      known.set(version, release.info.requires_dist ?? []);
    }
  const result = record("pypi", name, checked, releases, (version) => known.get(version));
  result.resolution = Object.fromEntries(
    [...known]
      .filter(([, requirements]) => Array.isArray(requirements))
      .map(([version, requirements]) => [version, { requirements: requirements as string[] }]),
  );
  const simple = await json<{ "project-status"?: { status?: string } }>(get, `https://pypi.org/simple/${name}/`, {
    accept: "application/vnd.pypi.simple.v1+json",
  });
  const status = simple["project-status"]?.status;
  if (status === "archived" || status === "deprecated") result.marker = { kind: status };
  else if (body.info.classifiers?.includes("Development Status :: 7 - Inactive")) result.marker = { kind: "inactive" };
  return result;
}

interface ComposerVersion {
  version?: string;
  time?: string;
  require?: Record<string, string> | "__unset";
  abandoned?: string | boolean | "__unset";
}

async function packagistPackage(
  get: Get,
  name: string,
  checked: string,
  prior?: PackageRecord,
): Promise<PackageRecord> {
  const response = await get(
    `https://repo.packagist.org/p2/${name}.json`,
    prior?.modified ? { "if-modified-since": prior.modified } : {},
  );
  if (response.status === 304 && prior) return { ...prior, checked };
  if (response.status === 404) return { name, checked, missing: true };
  const body = JSON.parse(response.body) as { minified?: string; packages: Record<string, ComposerVersion[]> };
  // Composer's minified metadata lists only what differs from the previous (newer) entry.
  let last: Record<string, unknown> = {};
  const entries = (body.packages[name] ?? []).map((entry) => {
    last = body.minified ? { ...last, ...entry } : { ...entry };
    for (const [key, value] of Object.entries(last)) if (value === "__unset") delete last[key];
    return { ...last } as ComposerVersion;
  });
  const requires = new Map(entries.map((entry) => [entry.version!, entry.require ?? {}]));
  const releases = entries.map((entry) => ({ version: entry.version!, date: entry.time ?? null }));
  const result = record("packagist", name, checked, releases, (version) => requires.get(version));
  const abandoned = entries[0]?.abandoned;
  if (abandoned)
    result.marker = { kind: "abandoned", ...(typeof abandoned === "string" && { replacement: abandoned }) };
  if (response.modified) result.modified = response.modified;
  return result;
}

async function nugetPackage(get: Get, name: string, checked: string): Promise<PackageRecord> {
  const root = registrationUrl(name);
  const response = await get(root);
  if (response.status === 404) return { name, checked, missing: true };
  const context: ImporterContext = { now: new Date(checked), fetchText: async (url) => (await get(url)).body };
  type Entry = {
    version: string;
    listed?: boolean;
    published?: string;
    deprecation?: { alternatePackage?: { id?: string } };
    dependencyGroups?: { targetFramework?: string; dependencies?: { id: string; range?: string }[] }[];
  };
  const entries = new Map<string, Entry>();
  for (const page of (JSON.parse(response.body) as { items: RegistrationPage[] }).items)
    for (const { catalogEntry } of (await pageItems(context, page, root, {})).items) {
      const entry = catalogEntry as Entry | undefined;
      if (entry) entries.set(entry.version, entry);
    }
  // Unlisted packages report 1900-01-01, which is not a publication date.
  const releases = [...entries.values()].map((entry) => ({
    version: entry.version,
    date: entry.published && !entry.published.startsWith("1900") ? entry.published : null,
    yanked: entry.listed === false,
  }));
  const result = record("nuget", name, checked, releases, (version) =>
    Object.fromEntries(
      (entries.get(version)?.dependencyGroups ?? []).map((group) => [
        group.targetFramework ?? "",
        Object.fromEntries((group.dependencies ?? []).map(({ id, range }) => [id, range ?? ""])),
      ]),
    ),
  );
  const newest = releases.filter((release) => !release.yanked).at(-1)?.version;
  const deprecation = entries.get(newest ?? "")?.deprecation;
  if (deprecation) {
    const replacement = deprecation.alternatePackage?.id;
    result.marker = { kind: "deprecated", ...(replacement && { replacement }) };
  }
  return result;
}

export const packages = { npm: npmPackage, pypi: pypiPackage, packagist: packagistPackage, nuget: nugetPackage };

/** A database timestamp; one without a zone is UTC. */
const utc = (value: string) => new Date(/[+Z]/u.test(value) ? value : `${value}Z`).toISOString();

export type CargoDependency = {
  name: string;
  range: string;
  optional: boolean;
  activationName: string;
  target: boolean;
  defaultFeatures: boolean;
  features: string[];
};

/** What the resolver needs to apply requested features, or nothing when no request can change the dependencies. */
function cargoFeatureData(
  features: Record<string, string[]>,
  dependencies: readonly CargoDependency[],
): ResolutionMetadata["cargo"] {
  const optional = new Set(dependencies.flatMap((item) => (item.optional ? [item.activationName] : [])));
  const relevant = new Set<string>();
  const matters = (member: string) =>
    member.startsWith("dep:") || member.includes("/") || relevant.has(member) || optional.has(member);
  for (let size = -1; size !== relevant.size; ) {
    size = relevant.size;
    for (const [name, members] of Object.entries(features)) if (members.some(matters)) relevant.add(name);
  }
  const requests = dependencies.some((item) => !item.defaultFeatures || item.features.length);
  if (!relevant.size && !optional.size && !requests) return;
  return {
    features: Object.fromEntries(
      [...relevant].sort().map((name) => [name, features[name]!.filter(matters).sort()] as const),
    ),
    dependencies: dependencies
      .map(
        (item) =>
          [
            item.name,
            item.range,
            item.activationName === item.name ? "" : item.activationName,
            item.optional,
            item.target,
            item.defaultFeatures,
            [...item.features].sort(),
          ] as const,
      )
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)),
  };
}

export function cargoResolution(
  features: Record<string, string[]>,
  dependencies: readonly CargoDependency[],
): ResolutionMetadata {
  const active = new Set<string>();
  const visited = new Set<string>();
  const omissions: [string, string][] = [];
  const pending = ["default"];
  for (let feature = pending.pop(); feature !== undefined; feature = pending.pop()) {
    if (visited.has(feature)) continue;
    visited.add(feature);
    if (feature.includes("/")) {
      omissions.push([feature, "cargo-feature-expression"]);
      // Strong dep/feature references activate the optional dependency even though its feature is unsupported.
      const owner = feature.split("/", 1)[0]!;
      if (!owner.endsWith("?")) active.add(owner);
    } else if (feature.startsWith("dep:")) {
      active.add(feature.slice(4));
    } else if (Object.hasOwn(features, feature)) {
      for (const member of features[feature]!) pending.push(member);
    } else if (feature !== "default") {
      active.add(feature);
    }
  }

  const declarations = new Map<string, string[]>();
  for (const { name, range, activationName, optional, target, defaultFeatures, features } of dependencies) {
    const reason = target ? "cargo-target" : optional && !active.has(activationName) ? "cargo-optional" : undefined;
    if (reason) omissions.push([`${name} ${range}`, reason]);
    else {
      // For readers without feature support: followed with the crate's default features.
      if (!defaultFeatures || features.length) omissions.push([`${name} ${range}`, "cargo-custom-features"]);
      const ranges = declarations.get(name) ?? [];
      ranges.push(range);
      declarations.set(name, ranges);
    }
  }
  const cargo = cargoFeatureData(features, dependencies);
  return {
    ...(cargo && { cargo }),
    requirements: Object.fromEntries(
      [...declarations].map(([name, ranges]) => [name, [...new Set(ranges)].sort().join(", ")]),
    ),
    ...(omissions.length && { omissions }),
  };
}

/** RubyGems and crates.io publish whole-database dumps, so their records need no per-package request. */
export async function dumpRecords(
  registry: "rubygems" | "crates",
  source: string,
  cohort: readonly string[],
  checked: string,
): Promise<PackageRecord[]> {
  const wanted = new Set(cohort);
  const names = new Map<string, string>(); // package id to name
  const releases = new Map<string, Release & { id: string; package: string }>(); // version id to release
  const dependencies = new Map<string, Record<string, string>>(); // version id to requirements
  const cargoDependencies = new Map<string, CargoDependency[]>();
  const cargoFeatures = new Map<string, Record<string, string[]>>();
  const required = new Map<string, string>(); // dependency package id to name, for crates
  const addVersion = (id: string, owner: string, version: string, date: string | undefined, yanked: boolean) => {
    if (names.has(owner)) releases.set(id, { id, package: owner, version, date: date ? utc(date) : null, yanked });
  };
  const addDependency = (version: string, name: string, requirement: string) => {
    if (!releases.has(version)) return;
    const found = dependencies.get(version) ?? {};
    found[name] = requirement;
    dependencies.set(version, found);
  };
  if (registry === "rubygems") {
    for await (const [, row] of copyRows(source, ["rubygems"])) {
      required.set(row.id!, row.name!);
      if (wanted.has(row.name!)) names.set(row.id!, row.name!);
    }
    for await (const [, row] of copyRows(source, ["versions"])) {
      // Platform builds repeat a version; the plain Ruby build speaks for it.
      if (row.platform !== "ruby") continue;
      addVersion(row.id!, row.rubygem_id!, row.number!, row.created_at, row.indexed === "f");
    }
    for await (const [, row] of copyRows(source, ["dependencies"]))
      if (row.scope === "runtime")
        addDependency(row.version_id!, row.unresolved_name ?? row.rubygem_id!, row.requirements!);
  } else {
    for await (const row of csvFile(join(source, "crates.csv"))) {
      required.set(row.id!, row.name!);
      if (wanted.has(row.name!)) names.set(row.id!, row.name!);
    }
    for await (const row of csvFile(join(source, "versions.csv"))) {
      addVersion(row.id!, row.crate_id!, row.num!, row.created_at, row.yanked === "t");
      if (releases.has(row.id!) && row.features) cargoFeatures.set(row.id!, JSON.parse(row.features));
    }
    // Kind 0 is a normal runtime dependency.
    for await (const row of csvFile(join(source, "dependencies.csv"))) {
      if (row.kind !== "0" || !releases.has(row.version_id!)) continue;
      addDependency(row.version_id!, row.crate_id!, row.req!);
      const name = required.get(row.crate_id!) ?? row.crate_id!;
      const entries = cargoDependencies.get(row.version_id!) ?? [];
      entries.push({
        name,
        range: row.req!,
        activationName: row.explicit_name || name,
        optional: row.optional === "t",
        target: Boolean(row.target),
        defaultFeatures: row.default_features !== "f",
        // A PostgreSQL text array such as `{derive,std}`.
        features: (row.features ?? "")
          .replace(/[{}[\]"]/gu, "")
          .split(",")
          .filter(Boolean),
      });
      cargoDependencies.set(row.version_id!, entries);
    }
  }
  const byPackage = new Map<string, (Release & { id: string })[]>();
  for (const release of releases.values()) {
    const found = byPackage.get(release.package) ?? [];
    found.push(release);
    byPackage.set(release.package, found);
  }
  const found = new Map<string, PackageRecord>();
  for (const [id, name] of names) {
    const own = (byPackage.get(id) ?? []).sort((a, b) => (a.version < b.version ? -1 : 1));
    const ids = new Map(own.map((release) => [release.version, release.id]));
    const result = record(registry, name, checked, own, (version) =>
      Object.fromEntries(
        Object.entries(dependencies.get(ids.get(version)!) ?? {}).map(([key, range]) => [
          required.get(key) ?? key,
          range,
        ]),
      ),
    );
    if (registry === "crates") {
      result.resolution = Object.fromEntries(
        own
          .filter(({ yanked }) => !yanked)
          .map(({ id, version }) => [
            version,
            cargoResolution(cargoFeatures.get(id) ?? {}, cargoDependencies.get(id) ?? []),
          ]),
      );
    }
    if (own.length && own.every((release) => release.yanked)) result.marker = { kind: "yanked" };
    found.set(name, result);
  }
  return cohort.map((name) => found.get(name) ?? { name, checked, missing: true });
}

// Both directions stream: a full npm crawl is longer than the largest string Node can hold.
async function readRecords(file: string): Promise<Map<string, PackageRecord>> {
  const records = new Map<string, PackageRecord>();
  if (!(await stat(file).catch(() => undefined))) return records;
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
    try {
      const entry = JSON.parse(line) as PackageRecord;
      records.set(entry.name, entry);
    } catch {
      // An interrupted append leaves a torn last line; that package is read again.
    }
  }
  return records;
}

const line = (entry: unknown) => `${JSON.stringify(entry)}\n`;

/** Replace the file only once every record is written. */
export async function writeRecords(file: string, records: Iterable<unknown> | AsyncIterable<unknown>): Promise<void> {
  const text = Readable.from(
    (async function* () {
      for await (const entry of records) yield line(entry);
    })(),
  );
  const sink = createWriteStream(`${file}.part`);
  await (file.endsWith(".gz") ? pipeline(text, createGzip(), sink) : pipeline(text, sink));
  await rename(`${file}.part`, file);
}

/** Crawl what is missing or changed. Writes `<registry>.jsonl.gz` in cohort order once nothing is left. */
export async function crawl(
  registry: keyof typeof packages,
  cohort: readonly string[],
  directory: string,
  options: CrawlOptions = {},
) {
  await mkdir(directory, { recursive: true });
  const stateFile = join(directory, "state.json");
  const recordsFile = join(directory, "records.jsonl");
  const get = client(registry, options);
  const records = await readRecords(recordsFile);
  let state = await readCache<State>(stateFile);
  if (!state || state.done) {
    const changed = await changes(registry, get, cohort, state?.cursor);
    state = {
      run: (options.now ?? new Date()).toISOString(),
      cursor: changed.cursor,
      // What failed last time is read again.
      stale: [...new Set([...changed.stale, ...(state?.stale ?? [])])],
      done: false,
    };
    await writeCache(stateFile, state);
  }
  // Rewrite before appending, so a torn line never joins the next record.
  await writeRecords(recordsFile, records.values());
  const stale = new Set(state.stale);
  const run = state.run;
  const todo = cohort.filter((name) => {
    const prior = records.get(name);
    if (!prior) return true;
    const needsHistory = registry === "npm" && !prior.missing && prior.resolution === undefined;
    return (stale.has(name) || needsHistory) && prior.checked < run;
  });
  const queue = todo.slice(0, options.limit);
  const failed: string[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: crawlSources[registry].concurrency }, async () => {
      while (next < queue.length && !(options.deadline && Date.now() >= options.deadline)) {
        const name = queue[next++]!;
        try {
          const result = await packages[registry](get, name, run, records.get(name));
          records.set(name, result);
          await appendFile(recordsFile, line(result));
        } catch (error) {
          failed.push(name);
          if (error instanceof ImporterError || failed.length > 100) {
            next = queue.length;
            throw error;
          }
          console.error(`${name}: ${(error as Error).message}`);
        }
      }
    }),
  );
  const attempted = next;
  const complete = attempted >= todo.length;
  if (complete) {
    const ordered = cohort.flatMap((name) => records.get(name) ?? []);
    await writeRecords(join(directory, `${registry}.jsonl.gz`), ordered);
    await writeCache(stateFile, { ...state, stale: failed, done: true });
  }
  return { registry, cohort: cohort.length, fetched: attempted - failed.length, failed: failed.length, complete };
}

/** Download the newest dump and rebuild the records, unless it is the one already read. */
async function crawlDump(registry: "rubygems" | "crates", cohort: readonly string[], directory: string) {
  await mkdir(directory, { recursive: true });
  const { url, modified } = await latestDump(registry);
  const cursor = `${url} ${modified}`;
  const stateFile = join(directory, "state.json");
  const output = join(directory, `${registry}.jsonl.gz`);
  const prior = await readCache<State>(stateFile);
  if (
    prior?.cursor === cursor &&
    (registry !== "crates" || prior.historicalDependencies) &&
    (await stat(output).catch(() => undefined))
  )
    return { registry, cohort: cohort.length, fetched: 0, failed: 0, complete: true };
  const work = join(directory, "dump");
  await rm(work, { recursive: true, force: true });
  await mkdir(work);
  const archive = join(work, "archive");
  await download(url, archive);
  const source = registry === "rubygems" ? await rubygemsDump(archive, work) : await cratesDump(archive, work);
  const run = new Date().toISOString();
  const records = await dumpRecords(registry, source, cohort, run);
  await writeRecords(output, records);
  await rm(work, { recursive: true, force: true });
  await writeCache(stateFile, {
    run,
    cursor,
    stale: [],
    done: true,
    ...(registry === "crates" && { historicalDependencies: true }),
  } satisfies State);
  const fetched = records.filter((entry) => !entry.missing).length;
  return { registry, cohort: cohort.length, fetched, failed: cohort.length - fetched, complete: true };
}

export async function readCohort(path = COHORT_PATH): Promise<Record<CrawlRegistry, string[]>> {
  const { registries } = JSON.parse(gunzipSync(await readFile(path)).toString("utf8")) as {
    registries: Record<CrawlRegistry, string[]>;
  };
  return registries;
}

if (isMain(import.meta.url)) {
  const [registry, directory, ...rest] = process.argv.slice(2);
  if (!registry || !Object.hasOwn(crawlSources, registry) || !directory)
    throw new Error("Usage: registry-crawl.js <registry> <state-directory> [--max-minutes N] [--limit N]");
  const flag = (name: string) => {
    const index = rest.indexOf(name);
    return index === -1 ? undefined : Number(rest[index + 1]);
  };
  const minutes = flag("--max-minutes");
  const limit = flag("--limit");
  const started = Date.now();
  const cohort = (await readCohort())[registry as CrawlRegistry];
  const summary =
    registry === "rubygems" || registry === "crates"
      ? await crawlDump(registry, cohort, directory)
      : await crawl(registry as keyof typeof packages, cohort, directory, {
          ...(minutes && { deadline: started + minutes * 60_000 }),
          ...(limit && { limit }),
        });
  console.log(JSON.stringify({ ...summary, durationMs: Date.now() - started }));
}
