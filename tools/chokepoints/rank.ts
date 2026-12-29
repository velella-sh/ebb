// Rank the packages that bring old lines into the dependency trees of one release crawl.
// Usage: node dist/tools/chokepoints/rank.js <directory with registry-crawl-<registry>/ folders> <crawl-run-id>
// The history of the npm cohort is large: give Node --max-old-space-size=12000.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { type DependencyPathStep, oldLineIntroducers } from "../../src/chokepoints.js";
import { type DependencyGraph, type DependencyRelease, openDependencyGraph } from "../../src/dependency-graph.js";
import { resolveTreeAtDate, type TreeAtDateNode } from "../../src/dependency-tree.js";
import type { ReleaseLineState } from "../../src/line-states.js";
import { pep440Scheme } from "../../src/vers/pep440.js";
import { compareStrictSemver } from "../../src/vers/semver.js";
import { crawlPackagePurl, lineStates } from "../importers/line-states.js";
import { metric } from "../metrics/header.js";
import { capture, isMain } from "../process/exec.js";
import { buildDependencyGraph, readCrawlPackages } from "../release/build-dependency-graph.js";

const RESULT_FILE = "metrics/chokepoints/ranking.json";
const registries = ["npm", "pypi", "crates"] as const;
const TOP_INTRODUCERS = 100;
const TOP_OLD_LINES = 10;
const CACHED_PACKAGES = 8000;
/** Markers need values; without them most Python dependencies behind a marker are left out. */
const PYTHON_ENVIRONMENT = {
  implementation_name: "cpython",
  os_name: "posix",
  platform_python_implementation: "CPython",
  platform_system: "Linux",
  python_full_version: "3.13.0",
  python_version: "3.13",
  sys_platform: "linux",
};

interface OldLine {
  purl: string;
  line: string;
  state: "quiet" | "superseded";
  date: string;
  trees: number;
  /** From a package of the set to a release of this line; the shortest one seen. */
  path: DependencyPathStep[];
}

interface Introducer {
  purl: string;
  line: string;
  trees: number;
  oldLines: Map<string, OldLine>;
}

interface Release extends DependencyPathStep {
  dependencies: string[];
  issues: boolean;
  /** The crawl holds no requirements for this release, so its edges are unknown. */
  unknown: boolean;
  /** A declared runtime dependency is left out because the crawl cannot resolve it. */
  missing: boolean;
}

/** Issues that leave nothing out of the runtime tree. */
const EXPECTED_ISSUES = new Set(["depth-limit", "cycle", "npm-optional", "npm-peer"]);

export interface Totals {
  packages: number;
  resolved: number;
  treesWithIssues: number;
  treesWithOldLines: number;
  releases: number;
  releasesWithoutRequirements: number;
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const pathText = (path: readonly DependencyPathStep[]) => path.map((step) => `${step.purl}@${step.version}`).join(" ");
const shorter = (a: readonly DependencyPathStep[], b: readonly DependencyPathStep[]) =>
  a.length - b.length || byText(pathText(a), pathText(b));

function newestFirst(purl: string, a: string, b: string): number {
  try {
    return purl.startsWith("pkg:pypi/") ? pep440Scheme.compare(b, a) : compareStrictSemver(b, a);
  } catch {
    return 0; // The resolver leaves out a version it cannot order.
  }
}

/** Add one package's tree to the totals of every package line that brings an old line into it. */
export function addTree(
  introducers: Map<string, Introducer>,
  root: TreeAtDateNode,
  rows: readonly ReleaseLineState[],
): boolean {
  const found = oldLineIntroducers(root, rows);
  for (const { purl, line, introduces } of found) {
    const key = `${purl}\t${line}`;
    const total = introducers.get(key) ?? { purl, line, trees: 0, oldLines: new Map<string, OldLine>() };
    introducers.set(key, total);
    total.trees++;
    const seen = new Set<string>();
    for (const entry of introduces) {
      const old = `${entry.purl}\t${entry.line}`;
      const prior = total.oldLines.get(old);
      const next = prior ?? {
        purl: entry.purl,
        line: entry.line,
        state: entry.state,
        date: entry.date,
        trees: 0,
        path: entry.path,
      };
      if (shorter(entry.path, next.path) < 0) next.path = entry.path;
      if (!seen.has(old)) next.trees++;
      seen.add(old);
      total.oldLines.set(old, next);
    }
  }
  return found.length > 0;
}

export async function packedGraph(read: () => ReturnType<typeof readCrawlPackages>) {
  const built = await buildDependencyGraph(read(), 96 * 1024, true);
  return openDependencyGraph({
    size: built.bytes.length,
    read: async (offset, length) => built.bytes.subarray(offset, offset + length),
  });
}

/** Resolve every release that the packages of one registry's crawl bring in on `asOf`, each one once. */
export async function resolveReleases(
  read: () => ReturnType<typeof readCrawlPackages>,
  asOf: string,
  source?: DependencyGraph,
) {
  const graph = source ?? (await packedGraph(read));
  // A release sorted newest first costs the resolver one pass instead of a full sort.
  const history = new Map<string, DependencyRelease[]>();
  const memo = {
    lookup: graph.lookup,
    async releases(purl: string) {
      let releases = history.get(purl);
      if (!releases) {
        releases = (await graph.releases!(purl)).sort((a, b) => newestFirst(purl, a.version, b.version));
        // shortcut: drop everything when full; an LRU is worth it only if a run spends its time inflating.
        if (history.size >= CACHED_PACKAGES) history.clear();
        history.set(purl, releases);
      }
      return releases;
    },
  };

  const states = new Map<string, ReleaseLineState[]>();
  const roots = new Set<string>();
  for await (const { registry, record } of read()) {
    const purl = crawlPackagePurl(registry, record.name);
    roots.add(purl);
    const rows = lineStates(registry, record, asOf);
    if (rows.length) states.set(purl, rows);
  }

  // Every edge of a release is the same in every tree on one day, so each release is resolved once.
  const releases = new Map<string, Release>();
  const pending = new Map<string, DependencyPathStep>();
  async function expand(purl: string, range?: string) {
    const { root, issues } = await resolveTreeAtDate(memo, purl, {
      asOf,
      ...(range !== undefined && { range }),
      maxDepth: 1,
      pythonEnvironment: PYTHON_ENVIRONMENT,
    });
    if (!root) return;
    const release: Release = {
      purl,
      version: root.version,
      dependencies: root.dependencies.map((child) => `${child.purl}@${child.version}`),
      // Longer paths belong to a child's own expansion.
      unknown: issues.some((issue) => issue.path.length <= 1 && issue.reason === "requirements-unavailable"),
      issues: issues.some((issue) => issue.path.length <= 1 && issue.reason !== "depth-limit"),
      missing: issues.some((issue) => issue.path.length <= 1 && !EXPECTED_ISSUES.has(issue.reason)),
    };
    for (const child of root.dependencies) {
      const id = `${child.purl}@${child.version}`;
      if (!releases.has(id)) pending.set(id, { purl: child.purl, version: child.version });
    }
    return release;
  }

  const tops: string[] = [];
  for (const purl of [...roots].sort(byText)) {
    const release = await expand(purl);
    if (!release) continue;
    const id = `${purl}@${release.version}`;
    tops.push(id);
    releases.set(id, release);
  }
  while (pending.size) {
    // Sorted, so releases of one package are resolved together.
    const round = [...pending].sort(([a], [b]) => byText(a, b));
    pending.clear();
    for (const [id, { purl, version }] of round) {
      if (releases.has(id)) continue;
      const exact = purl.startsWith("pkg:npm/") ? version : `${purl.startsWith("pkg:cargo/") ? "=" : "=="}${version}`;
      releases.set(
        id,
        (await expand(purl, exact)) ?? { purl, version, dependencies: [], issues: true, unknown: true, missing: false },
      );
    }
  }

  return { roots, tops, releases, states };
}

/** Resolve every package of one registry's crawl on `asOf` and add its tree. */
export async function scanRegistry(
  read: () => ReturnType<typeof readCrawlPackages>,
  asOf: string,
  introducers: Map<string, Introducer>,
): Promise<Totals> {
  const { roots, tops, releases, states } = await resolveReleases(read, asOf);
  const totals: Totals = {
    packages: roots.size,
    resolved: tops.length,
    treesWithIssues: 0,
    treesWithOldLines: 0,
    releases: releases.size,
    releasesWithoutRequirements: [...releases.values()].filter((release) => release.unknown).length,
  };
  for (const top of tops) {
    const { root, rows, issues } = closure(top, releases, states);
    if (issues) totals.treesWithIssues++;
    if (addTree(introducers, root, rows)) totals.treesWithOldLines++;
  }
  return totals;
}

/**
 * The tree of one package with each release expanded once, at its shallowest place.
 * It keeps every dependency edge and a shortest path to it without repeating shared branches.
 */
function closure(top: string, releases: ReadonlyMap<string, Release>, states: ReadonlyMap<string, ReleaseLineState[]>) {
  const node = ({ purl, version }: Release): TreeAtDateNode => ({ purl, version, published: "", dependencies: [] });
  const root = node(releases.get(top)!);
  const seen = new Set([top]);
  const names = new Set<string>();
  const queue: [string, TreeAtDateNode][] = [[top, root]];
  let issues = false;
  for (const [id, parent] of queue) {
    const release = releases.get(id)!;
    issues ||= release.issues;
    names.add(release.purl);
    for (const childId of release.dependencies) {
      const child = node(releases.get(childId)!);
      parent.dependencies.push(child);
      names.add(child.purl);
      if (!seen.has(childId)) queue.push([childId, child]);
      seen.add(childId);
    }
  }
  return { root, rows: [...names].flatMap((name) => states.get(name) ?? []), issues };
}

/** The introducers in the most trees, each with the old lines it brings in most often. */
export function ranking(introducers: ReadonlyMap<string, Introducer>) {
  return [...introducers.values()]
    .sort(
      (a, b) =>
        b.trees - a.trees || b.oldLines.size - a.oldLines.size || byText(a.purl, b.purl) || byText(a.line, b.line),
    )
    .slice(0, TOP_INTRODUCERS)
    .map(({ purl, line, trees, oldLines }) => ({
      purl,
      line,
      trees,
      oldLineCount: oldLines.size,
      oldLines: [...oldLines.values()]
        .sort((a, b) => b.trees - a.trees || byText(a.purl, b.purl) || byText(a.line, b.line))
        .slice(0, TOP_OLD_LINES),
    }));
}

async function main(directory: string, crawlRun: string) {
  const introducers = new Map<string, Introducer>();
  const inputs = [];
  const totals: Record<string, Totals> = {};
  let asOf = "";
  for (const registry of registries) {
    const folder = join(directory, `registry-crawl-${registry}`);
    const file = join(folder, `${registry}.jsonl.gz`);
    const { run } = JSON.parse(await readFile(join(folder, "state.json"), "utf8")) as { run: string };
    asOf ||= run.slice(0, 10);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
    inputs.push({ registry, crawled: run, sha256: hash.digest("hex") });
    totals[registry] = await scanRegistry(() => readCrawlPackages([file]), asOf, introducers);
    console.log(registry, totals[registry]);
  }
  const report = metric({
    schemaVersion: "ebb.chokepoints.v1",
    asOf,
    revision: capture("git", ["rev-parse", "HEAD"]),
    crawlRun,
    inputs,
    pythonEnvironment: PYTHON_ENVIRONMENT,
    totals,
    introducerCount: introducers.size,
    items: ranking(introducers),
  });
  await mkdir(dirname(RESULT_FILE), { recursive: true });
  await writeFile(RESULT_FILE, JSON.stringify(report, null, 2) + "\n");
}

if (isMain(import.meta.url)) {
  const [directory, crawlRun] = process.argv.slice(2);
  if (!directory || !crawlRun) throw new Error("Usage: rank <crawl-directory> <crawl-run-id>");
  await main(directory, crawlRun);
}
