import type { DependencyGraph, DependencyRelease } from "./dependency-graph.js";
import { cargoEdges, cargoRequest } from "./dependency-tree/cargo.js";
import { pythonMarker } from "./dependency-tree/python.js";
import { semverRange } from "./dependency-tree/semver-range.js";
import { EbbError } from "./errors.js";
import { formatPurl, parsePurl, PurlError, purlIdentity } from "./purl.js";
import { isIsoDate } from "./registry.js";
import { compilePep440, pep440Prerelease, pep440Scheme } from "./vers/pep440.js";
import { compareStrictSemver, isValidStrictSemver } from "./vers/semver.js";

/** Options for a bounded offline dependency tree projection. */
export interface TreeAtDateOptions {
  /** Inclusive UTC day in YYYY-MM-DD format. */
  asOf: string;
  /** Registry range for the root. Defaults to the registry's unconstrained range. */
  range?: string;
  /** Explicit PEP 508 marker values, such as python_version or sys_platform. */
  pythonEnvironment?: Readonly<Record<string, string>>;
  /** Maximum expanded depth, with the root at depth zero. Defaults to 32. */
  maxDepth?: number;
  /** Maximum number of selected releases, including the root. Repeats do not count. Defaults to 1,000. */
  maxNodes?: number;
  /** Maximum attempted requirements and reported omissions. Defaults to 5,000. */
  maxRequirements?: number;
}

/** One selected occurrence of a release in the dependency tree. */
export interface TreeAtDateNode {
  /** Canonical versionless package URL. */
  purl: string;
  /** Registry version at this occurrence. */
  version: string;
  /** UTC publication day. */
  published: string;
  /** Selected direct dependencies in deterministic order. */
  dependencies: TreeAtDateNode[];
  /** Set when this release is expanded at another occurrence, so `dependencies` is empty here. */
  repeated?: true;
}

/** A declaration or branch the projection could not expand. */
export interface TreeAtDateIssue {
  /** Ancestral selected releases, starting with the root. */
  path: { purl: string; version: string }[];
  /** Registry declaration, or the root range. */
  requirement: string;
  /** Package URL, when the target could be identified. */
  purl?: string;
  /** Stable reason describing the omitted declaration or branch. */
  reason: string;
}

/** The selected tree and every encountered omission within the requested limits. */
export interface TreeAtDateResult {
  /** The selected root, or null when no eligible root was found. */
  root: TreeAtDateNode | null;
  /** Omitted or truncated branches in traversal order. */
  issues: TreeAtDateIssue[];
}

type Registry = "npm" | "pypi" | "cargo";
type Candidate = DependencyRelease & { prerelease: boolean };
type Constraint = { match(version: string): boolean; prereleases: boolean };
type Declaration = {
  requirement: string;
  name: string;
  range: string;
  marker?: string;
  reason?: string;
  features?: string[];
};
const PYTHON_PACKAGE = /^([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)\s*(.*)$/iu;
const NPM_PACKAGE = /^(?:(@[a-z0-9._~-]+)\/)?([a-z0-9._~-]+)$/iu;
const CARGO_PACKAGE = /^[a-z0-9_-]+$/iu;
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function limit(value: number | undefined, maximum: number, label: string, minimum: number) {
  const count = value ?? maximum;
  if (!Number.isInteger(count) || count < minimum || count > maximum)
    throw new RangeError(`${label} must be an integer from ${minimum} to ${maximum}.`);
  return count;
}

function constraint(registry: Registry, range: string): Constraint | undefined {
  if (range.length > 1024) return;
  if (registry === "pypi") {
    try {
      return compilePep440(range);
    } catch {
      return;
    }
  }
  const match = semverRange(range, registry === "cargo");
  if (match) return { match, prereleases: true };
}

/** @internal Canonical package URL of a registry dependency name. */
export function dependencyPurl(registry: string, name: string): string | undefined {
  if (registry === "pypi" && PYTHON_PACKAGE.exec(name)?.[1] === name) {
    return formatPurl({ type: registry, name });
  }
  if (registry === "cargo" && CARGO_PACKAGE.test(name)) return formatPurl({ type: registry, name });
  const npm = registry === "npm" ? NPM_PACKAGE.exec(name) : null;
  if (npm) return formatPurl({ type: registry, name: npm[2]!, ...(npm[1] && { namespace: npm[1] }) });
}

function pythonRequirement(requirement: string): Declaration {
  const separator = requirement.indexOf(";");
  const spec = (separator < 0 ? requirement : requirement.slice(0, separator)).trim();
  const match = PYTHON_PACKAGE.exec(spec);
  if (!match) return { requirement, name: "", range: "", reason: "unsupported-requirement" };
  const [, name, raw] = match;
  const suffix = raw!.trim();
  const range = suffix.startsWith("(") && suffix.endsWith(")") ? suffix.slice(1, -1) : suffix;
  return {
    requirement,
    name: name!,
    range,
    ...(suffix.startsWith("[") && { reason: "python-extra" }),
    ...(separator >= 0 && { marker: requirement.slice(separator + 1) }),
  };
}

function declarations(requirements: NonNullable<DependencyRelease["requirements"]>): Declaration[] {
  return (
    Array.isArray(requirements)
      ? requirements.map(pythonRequirement)
      : Object.entries(requirements).map(([name, range]) => ({ name, range, requirement: `${name} ${range}` }))
  ).sort((a, b) => byText(a.name, b.name) || byText(a.requirement, b.requirement));
}

// One declaration per package: its ranges are joined and its requested features are merged.
function cargoDeclarations(data: NonNullable<DependencyRelease["cargo"]>, requested: Iterable<string>) {
  const omissions: [string, string][] = [];
  const found = new Map<string, { ranges: Set<string>; features: Set<string> }>();
  for (const { name, range, features, reason } of cargoEdges(data, requested)) {
    if (reason) {
      omissions.push([`${name} ${range}`, reason]);
      continue;
    }
    const entry = found.get(name) ?? { ranges: new Set(), features: new Set() };
    found.set(name, entry);
    entry.ranges.add(range);
    for (const feature of features) entry.features.add(feature);
  }
  const declared: Declaration[] = [...found]
    .sort(([a], [b]) => byText(a, b))
    .map(([name, { ranges, features }]) => {
      const range = [...ranges].sort(byText).join(", ");
      return { name, range, requirement: `${name} ${range}`, features: [...features].sort(byText) };
    });
  return { declared, omissions };
}

/**
 * Resolve an offline runtime dependency tree as of a UTC day using recorded releases.
 * @throws EbbError for an invalid day or package URL; RangeError for an invalid traversal limit.
 */
export async function resolveTreeAtDate(
  graph: DependencyGraph,
  purl: string,
  options: TreeAtDateOptions,
): Promise<TreeAtDateResult> {
  const { asOf, range, pythonEnvironment = {} } = options;
  if (!isIsoDate(asOf)) throw new EbbError("invalid-date", "asOf must be a UTC day written as YYYY-MM-DD.");
  const maxDepth = limit(options.maxDepth, 32, "maxDepth", 0);
  const maxNodes = limit(options.maxNodes, 1000, "maxNodes", 1);
  const maxRequirements = limit(options.maxRequirements, 5000, "maxRequirements", 0);
  const parsed = parsePurl(purl);
  if (parsed.version || parsed.subpath || parsed.qualifiers) throw new PurlError("Expected a versionless package URL.");
  const canonical = purlIdentity(parsed);
  const registry = parsed.type;
  const issues: TreeAtDateIssue[] = [];
  if (registry !== "npm" && registry !== "pypi" && registry !== "cargo") {
    return {
      root: null,
      issues: [{ path: [], purl: canonical, requirement: range ?? "", reason: "unsupported-registry" }],
    };
  }
  const ecosystem: Registry = registry;
  const rootRange = range ?? (registry === "pypi" ? "" : "*");
  if (!graph.releases)
    return {
      root: null,
      issues: [{ path: [], purl: canonical, requirement: rootRange, reason: "history-unavailable" }],
    };
  const history = new Map<string, Candidate[]>();
  const path: TreeAtDateIssue["path"] = [];
  // The shallowest depth and every requested Cargo feature that each release was expanded with.
  const expanded = new Map<string, { depth: number; features: Set<string> }>();
  let depthLimited = false;
  let attempted = 0;
  let exhausted = false;

  function report(reason: string, requirement: string, dependency?: string) {
    issues.push({ path: [...path], requirement, reason, ...(dependency !== undefined && { purl: dependency }) });
    return null;
  }

  async function candidates(dependency: string) {
    const cached = history.get(dependency);
    if (cached) return cached;
    const releases = (await graph.releases?.(dependency)) ?? [];
    const selected: Candidate[] = [];
    const compare = ecosystem === "pypi" ? pep440Scheme.compare : compareStrictSemver;
    for (const release of releases) {
      if (release.published !== null && (!isIsoDate(release.published) || release.published > asOf)) continue;
      if (release.version.length > 256) continue;
      if (ecosystem === "pypi") {
        try {
          selected.push({ ...release, prerelease: pep440Prerelease(release.version) });
        } catch {
          // Unorderable version strings are outside the PEP 440 projection.
        }
      } else if (isValidStrictSemver(release.version)) {
        selected.push({ ...release, prerelease: release.version.split("+", 1)[0]!.includes("-") });
      }
    }
    selected.sort((a, b) => compare(b.version, a.version) || byText(b.version, a.version));
    history.set(dependency, selected);
    return selected;
  }

  function consume(requirement: string, dependency?: string) {
    if (attempted++ < maxRequirements) return true;
    report("requirement-limit", requirement, dependency);
    exhausted = true;
    return false;
  }

  async function visit(
    dependency: string,
    text: string,
    requirement: string,
    features: readonly string[],
  ): Promise<TreeAtDateNode | null> {
    if (path.length > maxDepth) {
      depthLimited = true;
      return report("depth-limit", requirement, dependency);
    }
    const compiled = constraint(ecosystem, text);
    if (!compiled) return report("unsupported-requirement", requirement, dependency);
    const available = await candidates(dependency);
    if (!available.length) return report("no-recorded-release-at-date", requirement, dependency);
    const eligible = available.filter(({ version }) => compiled.match(version));
    if (eligible.some(({ published }) => published === null))
      report("publication-date-unavailable", requirement, dependency);
    const dated = eligible.filter(({ published }) => published !== null);
    const selected = compiled.prereleases ? dated[0] : (dated.find(({ prerelease }) => !prerelease) ?? dated[0]);
    if (!selected?.published) {
      return eligible.length ? null : report("no-matching-version", requirement, dependency);
    }
    const { version, published, requirements } = selected;
    if (path.some((ancestor) => ancestor.purl === dependency && ancestor.version === version))
      return report("cycle", requirement, dependency);

    const node: TreeAtDateNode = { purl: dependency, version, published, dependencies: [] };
    const key = `${dependency}@${version}`;
    const seen = expanded.get(key);
    const requested = selected.cargo ? cargoRequest(selected.cargo, features) : [];
    // New features, or a shallower occurrence after a depth limit cut, can reach further branches.
    if (
      seen &&
      requested.every((feature) => seen.features.has(feature)) &&
      (!depthLimited || path.length >= seen.depth)
    )
      return { ...node, repeated: true };
    if (!seen && expanded.size >= maxNodes) return report("node-limit", requirement, dependency);
    const unified = new Set([...(seen?.features ?? []), ...requested]);
    expanded.set(key, { depth: path.length, features: unified });
    const cargo = selected.cargo && cargoDeclarations(selected.cargo, unified);
    path.push({ purl: dependency, version });
    for (const [omitted, reason] of [...(cargo?.omissions ?? selected.omissions ?? [])].sort(
      ([a, ar], [b, br]) => byText(a, b) || byText(ar, br),
    )) {
      if (!consume(omitted, dependency)) break;
      report(reason, omitted, dependency);
    }
    if (!cargo && requirements === null) report("requirements-unavailable", requirement, dependency);
    else if (!exhausted) {
      for (const declaration of cargo?.declared ?? declarations(requirements!)) {
        const { name, range, marker, reason } = declaration;
        if (!consume(declaration.requirement)) break;
        if (marker !== undefined) {
          const applies = pythonMarker(marker, pythonEnvironment);
          if (applies === false) continue;
          if (applies === undefined) {
            report("python-marker-unavailable", declaration.requirement, dependencyPurl(ecosystem, name));
            continue;
          }
        }
        const child = dependencyPurl(ecosystem, name);
        if (!child || reason) report(reason ?? "unsupported-requirement", declaration.requirement, child);
        else {
          const result = await visit(child, range, declaration.requirement, declaration.features ?? []);
          if (result) node.dependencies.push(result);
        }
        if (exhausted) break;
      }
    }
    path.pop();
    return node;
  }

  return { root: await visit(canonical, rootRange, rootRange, ["default"]), issues };
}
