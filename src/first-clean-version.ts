import type { DependencyGraph, DependencyRelease } from "./dependency-graph.js";
import {
  dependencyPurl,
  resolveTreeAtDate,
  type TreeAtDateIssue,
  type TreeAtDateNode,
  type TreeAtDateOptions,
} from "./dependency-tree.js";
import { EbbError } from "./errors.js";
import { parsePurl, PurlError, purlIdentity } from "./purl.js";
import { isIsoDate } from "./registry.js";
import { pep440Prerelease, pep440Scheme } from "./vers/pep440.js";
import { compareStrictSemver, isValidStrictSemver } from "./vers/semver.js";

/** Options for a first clean version query. The tree options apply to every release walked. */
export interface FirstCleanVersionOptions extends Omit<TreeAtDateOptions, "range"> {
  /** Versionless package URL of the dependency to look for, in the same registry. */
  dependency: string;
}

/** Whether one release's runtime tree brings in the dependency. */
export interface FirstCleanRelease {
  /** Registry version. */
  version: string;
  /** UTC publication day, or null when the registry supplied none. */
  published: string | null;
  /** `unknown` when the dependency was not found but the tree is incomplete. */
  dependency: "present" | "absent" | "unknown";
  /** Why an `unknown` tree is incomplete, as tree issue reasons. */
  reasons?: string[];
}

/** The first release that no longer brings in a dependency. */
export interface FirstCleanVersionResult {
  /** Canonical package URL that was walked. */
  purl: string;
  /** Canonical package URL of the dependency looked for. */
  dependency: string;
  /** Inclusive UTC day of the projection. */
  asOf: string;
  /**
   * `dropped`: `firstClean` is the answer. `unverified`: `firstClean` is clean, but an earlier release is unknown.
   * `never-dropped`: no later release is clean. `never-present`: no release brought it in.
   * `unknown`: the records cannot decide.
   */
  status: "dropped" | "unverified" | "never-dropped" | "never-present" | "unknown";
  /** First clean release after one that brought the dependency in, or null. */
  firstClean: string | null;
  /** Releases after `firstClean` where the dependency came back. */
  reintroduced: string[];
  /** Every final release walked, in version order. */
  releases: FirstCleanRelease[];
  /** Set when no release could be walked. */
  reason?: "unsupported-registry" | "history-unavailable" | "no-recorded-release-at-date";
}

// Declarations outside the runtime tree by definition: they hide nothing unless they name the dependency itself.
const OUTSIDE_RUNTIME = new Set(["npm-optional", "npm-peer", "cargo-optional", "cargo-target"]);

function hides(issue: TreeAtDateIssue, registry: string, dependency: string) {
  if (issue.reason === "cycle") return false;
  const name = issue.requirement.split(/[\s[<>=!~(;]/u, 1)[0]!;
  if (dependencyPurl(registry, name) === dependency) return true;
  const extraOnly =
    issue.reason === "python-marker-unavailable" &&
    /;.*\bextra\s*==/u.test(issue.requirement) &&
    !/\sor\s/u.test(issue.requirement);
  return !extraOnly && !OUTSIDE_RUNTIME.has(issue.reason);
}

const brings = (node: TreeAtDateNode, dependency: string): boolean =>
  node.dependencies.some((child) => child.purl === dependency || brings(child, dependency));

/**
 * Walk a package's final releases in version order and report the first one that no longer brings in a dependency.
 * @throws EbbError for an invalid day or package URL; RangeError for an invalid traversal limit.
 */
export async function findFirstCleanVersion(
  graph: DependencyGraph,
  purl: string,
  options: FirstCleanVersionOptions,
): Promise<FirstCleanVersionResult> {
  const { dependency, ...treeOptions } = options;
  const { asOf } = treeOptions;
  if (!isIsoDate(asOf)) throw new EbbError("invalid-date", "asOf must be a UTC day written as YYYY-MM-DD.");
  const [root, target] = [purl, dependency].map((value) => {
    const parsed = parsePurl(value);
    if (parsed.version || parsed.subpath || parsed.qualifiers)
      throw new PurlError("Expected a versionless package URL.");
    return { type: parsed.type, purl: purlIdentity(parsed) };
  }) as [{ type: string; purl: string }, { type: string; purl: string }];
  if (root.type !== target.type) throw new PurlError("The package and the dependency must share a registry.");
  const registry = root.type;
  const result: FirstCleanVersionResult = {
    purl: root.purl,
    dependency: target.purl,
    asOf,
    status: "unknown",
    firstClean: null,
    reintroduced: [],
    releases: [],
  };
  if (registry !== "npm" && registry !== "pypi" && registry !== "cargo")
    return { ...result, reason: "unsupported-registry" };
  if (!graph.releases) return { ...result, reason: "history-unavailable" };

  const history = new Map<string, Promise<DependencyRelease[]>>();
  const cached: DependencyGraph = {
    lookup: (name, line) => graph.lookup(name, line),
    releases(name) {
      let found = history.get(name);
      if (!found) history.set(name, (found = graph.releases!(name)));
      return found;
    },
  };
  const final = (version: string) => {
    if (version.length > 256) return false;
    if (registry !== "pypi") return isValidStrictSemver(version) && !version.split("+", 1)[0]!.includes("-");
    try {
      return !pep440Prerelease(version);
    } catch {
      return false;
    }
  };
  const compare = registry === "pypi" ? pep440Scheme.compare : compareStrictSemver;
  const walked = (await cached.releases!(root.purl))
    .filter(
      ({ version, published }) => final(version) && (published === null || (isIsoDate(published) && published <= asOf)),
    )
    .sort((a, b) => compare(a.version, b.version) || (a.version < b.version ? -1 : a.version > b.version ? 1 : 0));
  if (!walked.length) return { ...result, reason: "no-recorded-release-at-date" };

  const exact = { npm: "", pypi: "==", cargo: "=" }[registry];
  let seen = false;
  let gap = false;
  let unverified = false;
  let previous: FirstCleanRelease["dependency"] = "unknown";
  for (const { version, published } of walked) {
    const release: FirstCleanRelease = { version, published, dependency: "unknown" };
    result.releases.push(release);
    const tree = await resolveTreeAtDate(cached, root.purl, { ...treeOptions, range: exact + version });
    if (tree.root?.version === version && brings(tree.root, target.purl)) release.dependency = "present";
    else {
      const reasons = tree.issues.filter((issue) => hides(issue, registry, target.purl)).map(({ reason }) => reason);
      if (tree.root?.version === version && !reasons.length) release.dependency = "absent";
      else release.reasons = [...new Set(reasons.length ? reasons : ["publication-date-unavailable"])].sort();
    }

    if (release.dependency === "unknown") gap = true;
    else {
      if (release.dependency === "present") {
        seen = true;
        if (result.firstClean !== null && previous === "absent") result.reintroduced.push(version);
      } else if (seen && result.firstClean === null) {
        result.firstClean = version;
        unverified = gap;
      }
      previous = release.dependency;
    }
  }

  if (result.firstClean !== null) result.status = unverified ? "unverified" : "dropped";
  else if (!gap) result.status = seen ? "never-dropped" : "never-present";
  return result;
}
