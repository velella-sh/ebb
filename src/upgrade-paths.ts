import {
  bundledCompatibilityTables,
  createCompatibilityReader,
  type CompatibilityRow,
  type CompatibilityTable,
  type EvidenceFilter,
} from "./compat.js";
import { supportedVersions } from "./pick-version.js";
import { normalizePurl, parsePurl, purlIdentity } from "./purl.js";
import { SCHEMES_BY_PURL_TYPE, type RegistryV2Rule } from "./registry.js";
import { sourcesOf } from "./sources-of.js";
import {
  optimizeSupport,
  type SupportOptimizerComponent,
  type SupportOptimizerOptions,
  type SupportOptimizerWindow,
} from "./support-optimizer.js";
import { parseVersLenient, versContains, versionScheme } from "./vers.js";

/** A cited source behind a transition restriction, permission or compatibility row. */
export interface UpgradePathSource {
  /** Source URL. */
  readonly url: string;
  /** Source title. */
  readonly title: string;
  /** UTC day (YYYY-MM-DD) the source was read, when recorded. */
  readonly accessedAt?: string;
}

/** One component that may move during the upgrade. */
export interface UpgradePathComponent {
  /** Canonical versionless Package URL of the component. */
  readonly purl: string;
  /** Evidenced published versions that bound the search domain. */
  readonly versions: readonly string[];
  /** Explicit documented support windows keyed by exact version. Bounds are inclusive UTC days. */
  readonly windows?: Readonly<Record<string, readonly SupportOptimizerWindow[]>>;
  /** Cited vendor rule forbidding a step over a published major or minor release line. */
  readonly noSkip?: { readonly segment: "major" | "minor"; readonly source: UpgradePathSource };
}

/** Cited permission to change several components in one step. */
export interface UpgradePathSimultaneousChange {
  /** Components that may change together. */
  readonly purls: readonly string[];
  /** Source that documents the joint change. */
  readonly source: UpgradePathSource;
}

/** Options for deriving upgrade paths between two explicit states. */
export interface UpgradePathsOptions {
  /** Components that bound the search. */
  readonly components: readonly UpgradePathComponent[];
  /** Exact current version of every component, keyed by PURL. */
  readonly start: Readonly<Record<string, string>>;
  /** Versions to reach, keyed by PURL. Components left out may move forward or stay. */
  readonly target: Readonly<Record<string, string>>;
  /** Reference UTC day (YYYY-MM-DD); defaults to today's UTC day. */
  readonly asOf?: string;
  /** Joint changes with cited support. Every other step changes exactly one component. */
  readonly simultaneous?: readonly UpgradePathSimultaneousChange[];
  /** Permit entering releases without documented support on `asOf`. Defaults to false. */
  readonly allowUnsupportedIntermediates?: boolean;
  /** Maximum search states to visit. Defaults to 10000. */
  readonly maxStates?: number;
  /** Custom lifecycle rules instead of the active data. */
  readonly rules?: readonly RegistryV2Rule[];
  /** Custom compatibility tables instead of the bundled tables. */
  readonly tables?: readonly CompatibilityTable[];
  /** Compatibility evidence filter. Defaults to all kinds with documented precedence. */
  readonly evidence?: EvidenceFilter;
  /** Compatibility assertion scope. Defaults to runtime; `*` includes every scope. */
  readonly scope?: string;
  /** Observation cutoff UTC day (YYYY-MM-DD). */
  readonly observedAt?: string;
}

/** One component at one version. */
export interface UpgradePathSelection {
  /** Canonical versionless Package URL. */
  readonly purl: string;
  /** Exact version. */
  readonly version: string;
}

/** One version change inside a step. */
export interface UpgradePathChange {
  /** Canonical versionless Package URL. */
  readonly purl: string;
  /** Version before the step. */
  readonly from: string;
  /** Version after the step. */
  readonly to: string;
}

/** Evidence that permits one edge of a path. */
export interface UpgradePathEvidence {
  /** What the source establishes. */
  readonly detail: string;
  /** Cited source. */
  readonly source: UpgradePathSource;
}

/** One permitted transition between two tuples. */
export interface UpgradePathStep {
  /** Tuple before the step. */
  readonly from: readonly UpgradePathSelection[];
  /** Tuple after the step. */
  readonly to: readonly UpgradePathSelection[];
  /** Components changed by the step. */
  readonly changes: readonly UpgradePathChange[];
  /** Compatibility rows and vendor permissions behind the step. */
  readonly evidence: readonly UpgradePathEvidence[];
}

/** What a path is ranked first for. */
export type UpgradePathObjective = "shortest" | "fewest-changes";

/** One route from the start to the target. */
export interface UpgradePath {
  /** Objectives this route satisfies best. */
  readonly objectives: readonly UpgradePathObjective[];
  /** Number of steps. */
  readonly stepCount: number;
  /** Distinct components the route touches. */
  readonly changedComponents: readonly string[];
  /** Ordered transitions. */
  readonly steps: readonly UpgradePathStep[];
}

/** Why a transition was rejected. */
export type UpgradePathBlockerReason =
  | "incompatible"
  | "missing-evidence"
  | "expired"
  | "unsupported"
  | "unknown-support"
  | "jump-restricted"
  | "unpublished-target"
  | "downgrade";

/** One rejected transition, release or pair. */
export interface UpgradePathBlocker {
  /** Machine-readable reason. */
  readonly reason: UpgradePathBlockerReason;
  /** The blocking releases: a pair for compatibility and jumps, one release for support. */
  readonly pair: readonly UpgradePathSelection[];
  /** Human-readable explanation. */
  readonly detail: string;
  /** Sources behind the rejection; empty when the evidence itself is missing. */
  readonly sources: readonly UpgradePathSource[];
}

/** Offline result of an upgrade path query. */
export interface UpgradePathsResult {
  /** Wire identifier of the upgrade-paths profile. */
  readonly schemaVersion: "ebb.upgrade-paths.v1";
  /** Normalized query. */
  readonly query: {
    /** Evaluation UTC day. */
    readonly asOf: string;
    /** Normalized starting tuple. */
    readonly start: readonly UpgradePathSelection[];
    /** Normalized target, possibly partial. */
    readonly target: readonly UpgradePathSelection[];
    /** Whether unsupported releases may be entered. */
    readonly allowUnsupportedIntermediates: boolean;
    /** State budget. */
    readonly maxStates: number;
    /** Compatibility evidence filter. */
    readonly evidence: EvidenceFilter;
    /** Compatibility assertion scope. */
    readonly scope: string;
    /** Observation cutoff, or null. */
    readonly observedAt: string | null;
  };
  /** Outcome of the search. */
  readonly status: "found" | "no-route" | "insufficient-evidence" | "budget-exhausted";
  /** Human-readable summary. */
  readonly reason: string;
  /** True when the search finished and no evidence gap could hide a better route. */
  readonly complete: boolean;
  /** Support state of the starting tuple, per component. */
  readonly startSupport: readonly (UpgradePathSelection & { readonly support: "supported" | "expired" | "unknown" })[];
  /** Best route per objective; one entry when both agree. */
  readonly paths: readonly UpgradePath[];
  /** Rejected transitions met during the search. */
  readonly blockers: readonly UpgradePathBlocker[];
  /** Search states visited. */
  readonly visitedStates: number;
}

const DEFAULT_MAX_STATES = 10_000;
// Same pre-release shape compat.ts treats as unstable.
const PRERELEASE = /(?:\d[-.]?(?:alpha|beta|preview|pre|dev|rc|a|b)\d*)(?:[-.+]|$)|\d-[A-Za-z]/i;
const ALWAYS: readonly SupportOptimizerWindow[] = [{ from: "1000-01-01", to: "9999-12-30" }];

interface Domain {
  readonly purl: string;
  readonly component: UpgradePathComponent;
  readonly start: string;
  readonly target: string | undefined;
  readonly versions: readonly string[];
  readonly compare: (left: string, right: string) => number;
}

interface Edge {
  readonly tuple: readonly string[];
  readonly changed: readonly number[];
  readonly permission?: UpgradePathSource;
}

interface State {
  readonly tuple: readonly string[];
  readonly touched: ReadonlySet<number>;
  readonly parent?: State;
  readonly edge?: Edge;
}

function identityOf(purl: string): string {
  return purlIdentity(parsePurl(normalizePurl(purl)));
}

function byIdentity(record: Readonly<Record<string, string>>, label: string): Map<string, string> {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new TypeError(`options.${label} must be an object keyed by PURL.`);
  }
  const result = new Map<string, string>();
  for (const [purl, version] of Object.entries(record)) {
    if (typeof version !== "string" || version.trim() === "") {
      throw new TypeError(`options.${label} versions must be non-empty strings.`);
    }
    result.set(identityOf(purl), version);
  }
  return result;
}

function replaceAt(tuple: readonly string[], index: number, version: string): string[] {
  const next = [...tuple];
  next[index] = version;
  return next;
}

function releaseLine(version: string, segment: "major" | "minor"): string {
  return version
    .replace(/^v/i, "")
    .split(/[^0-9]+/)
    .slice(0, segment === "major" ? 1 : 2)
    .join(".");
}

/**
 * Derives a sequence of compatible intermediate tuples from an explicit start to a target.
 * Each step changes one component unless a cited joint change allows more, moves forward only,
 * and is checked with {@link optimizeSupport}. Compatibility does not guarantee application
 * behavior. Queries stay offline and never edit a repository.
 */
export function upgradePaths(options: UpgradePathsOptions): UpgradePathsResult {
  if (!options || typeof options !== "object") throw new TypeError("upgradePaths requires an options object.");
  if (!Array.isArray(options.components) || options.components.length === 0) {
    throw new TypeError("upgradePaths requires at least one component in options.components.");
  }
  const maxStates = options.maxStates ?? DEFAULT_MAX_STATES;
  if (!Number.isSafeInteger(maxStates) || maxStates < 1) {
    throw new RangeError("options.maxStates must be a positive integer.");
  }
  const asOf = options.asOf ?? new Date().toISOString().slice(0, 10);
  const evidence = options.evidence ?? "all";
  const scope = options.scope ?? "runtime";
  const observedAt = options.observedAt ?? null;
  const allowUnsupported = options.allowUnsupportedIntermediates === true;
  const start = byIdentity(options.start, "start");
  const target = byIdentity(options.target, "target");

  const purls = options.components.map((component) => identityOf(component.purl));
  const known = new Set(purls);
  if (known.size !== purls.length) throw new TypeError("upgradePaths components must be unique.");
  for (const purl of [...start.keys(), ...target.keys()]) {
    if (!known.has(purl)) throw new TypeError(`${purl} is in start or target but not in components.`);
  }

  const subjectOf = new Map<CompatibilityRow, string>();
  const tables = (options.tables ?? bundledCompatibilityTables()).map((table) => ({
    ...table,
    rows: table.rows.filter((row) => {
      const subject = identityOf(row.subject);
      if (!known.has(subject)) return false;
      subjectOf.set(row, subject);
      return true;
    }),
  }));
  const reader = createCompatibilityReader(tables);
  const shared: Omit<SupportOptimizerOptions, "components" | "minDays"> = {
    asOf,
    evidence,
    scope,
    ...(observedAt === null ? {} : { observedAt }),
    ...(options.rules === undefined ? {} : { rules: options.rules }),
  };

  const domains: Domain[] = options.components
    .map((component) => {
      const purl = identityOf(component.purl);
      const from = start.get(purl);
      if (from === undefined) throw new TypeError(`options.start is missing ${purl}.`);
      if (!Array.isArray(component.versions) || component.versions.length === 0) {
        throw new TypeError(`Component ${purl} versions must be a non-empty array of strings.`);
      }
      const row = [...subjectOf].find(([, subject]) => subject === purl)?.[0];
      const scheme = row
        ? parseVersLenient(row.subjectVers).scheme
        : (SCHEMES_BY_PURL_TYPE[parsePurl(purl).type]?.[0] ?? "semver");
      const compare = (left: string, right: string) => versionScheme(scheme).compare(left, right);
      return {
        purl,
        component,
        start: from,
        target: target.get(purl),
        versions: [...new Set([...component.versions, from])].sort(compare),
        compare,
      };
    })
    .sort((left, right) => (left.purl < right.purl ? -1 : 1));

  const selections = (tuple: readonly string[]): UpgradePathSelection[] =>
    domains.map((domain, index) => ({ purl: domain.purl, version: tuple[index]! }));

  const blockers = new Map<string, UpgradePathBlocker>();
  const block = (blocker: UpgradePathBlocker): void => {
    blockers.set(`${blocker.reason}|${blocker.pair.map((s) => `${s.purl}@${s.version}`).join("|")}`, blocker);
  };

  // Support of every release, classified once by the shared optimizer.
  const classified = optimizeSupport({
    ...shared,
    minDays: 0,
    maxStates: 1,
    tables: [],
    components: domains.map(
      ({ purl, versions, component }): SupportOptimizerComponent => ({
        purl,
        versions,
        ...(component.windows === undefined ? {} : { windows: component.windows }),
      }),
    ),
  });
  const unsupported = new Map(classified.unknown.map((entry) => [`${entry.purl}@${entry.version}`, entry]));

  const supportSources = (purl: string, version: string): UpgradePathSource[] => {
    const rules = options.rules === undefined ? {} : { rules: options.rules };
    const line = supportedVersions(purl, { asOf, ...rules }).lines.find((entry) => {
      try {
        return versContains(entry.vers, version);
      } catch {
        return false;
      }
    });
    if (!line?.ruleId) return [];
    return sourcesOf(line.ruleId, { asOf, ...rules }).sources.map(({ url, title, accessedAt }) => ({
      url,
      title,
      ...(accessedAt === undefined ? {} : { accessedAt }),
    }));
  };

  /** Releases a step enters must be supported; releases kept from the start are tolerated. */
  const supportAllows = (tuple: readonly string[]): boolean => {
    let allowed = true;
    domains.forEach((domain, index) => {
      const version = tuple[index]!;
      if (version === domain.start) return;
      const entry = unsupported.get(`${domain.purl}@${version}`);
      if (!entry || allowUnsupported) return;
      allowed = false;
      const reason: UpgradePathBlockerReason =
        entry.reason === "support-ended"
          ? "expired"
          : entry.reason === "not-yet-supported" || entry.reason === "no-active-window"
            ? "unsupported"
            : "unknown-support";
      block({
        reason,
        pair: [{ purl: domain.purl, version }],
        detail: entry.detail,
        sources:
          reason === "expired" && domain.component.windows === undefined ? supportSources(domain.purl, version) : [],
      });
    });
    return allowed;
  };

  const compatibility = new Map<string, UpgradePathEvidence[] | null>();
  /** Returns the rows that admit the tuple, or null and records the blocking pairs. */
  const compatible = (tuple: readonly string[]): UpgradePathEvidence[] | null => {
    const key = tuple.join("\u0000");
    const cached = compatibility.get(key);
    if (cached !== undefined) return cached;
    const verdict = optimizeSupport({
      ...shared,
      minDays: 0,
      tables,
      components: domains.map(({ purl }, index) => ({
        purl,
        versions: [tuple[index]!],
        windows: { [tuple[index]!]: ALWAYS },
      })),
    });
    const version = new Map(domains.map((domain, index) => [domain.purl, tuple[index]!]));
    const admitted = verdict.ranked.length > 0;
    const proof: UpgradePathEvidence[] = [];
    let explained = false;
    for (const [subject, subjectVersion] of version) {
      const rows = reader
        .requirementsOf(subject, subjectVersion)
        .filter(
          (row) =>
            (evidence === "all" || row.kind === evidence) && (scope === "*" || (row.scope ?? "runtime") === scope),
        );
      const documented = rows.filter((row) => row.kind === "documented");
      for (const row of documented.length ? documented : rows) {
        const failed = row.requires.filter((requirement) => {
          const other = version.get(identityOf(requirement.purl));
          return other === undefined || !versContains(parseVersLenient(requirement.vers), other);
        });
        const detail = `${subject}@${subjectVersion} requires ${row.requires.map((r) => `${r.purl} ${r.vers}`).join(" and ")}.`;
        if (failed.length === 0) proof.push({ detail, source: row.source });
        if (admitted) continue;
        for (const requirement of failed) {
          const purl = identityOf(requirement.purl);
          const other = version.get(purl);
          explained = true;
          block({
            reason: other === undefined ? "missing-evidence" : "incompatible",
            pair: [
              { purl: subject, version: subjectVersion },
              ...(other === undefined ? [] : [{ purl, version: other }]),
            ],
            detail,
            sources: [row.source],
          });
        }
      }
    }
    if (!admitted && !explained) {
      for (const entry of verdict.unknown) {
        block({
          reason: "missing-evidence",
          pair: [{ purl: entry.purl, version: entry.version }],
          detail: entry.detail,
          sources: [],
        });
      }
    }
    const result = admitted ? proof : null;
    compatibility.set(key, result);
    return result;
  };

  const forward = (index: number, tuple: readonly string[]): string[] => {
    const domain = domains[index]!;
    const current = tuple[index]!;
    return domain.versions.filter((version) => {
      if (domain.compare(version, current) <= 0) return false;
      if (domain.target !== undefined && domain.compare(version, domain.target) > 0) return false;
      if (version !== domain.target && PRERELEASE.test(version)) return false;
      const rule = domain.component.noSkip;
      if (!rule) return true;
      const skipped = domain.versions.find((other) => {
        const line = releaseLine(other, rule.segment);
        return (
          !PRERELEASE.test(other) &&
          domain.compare(other, current) > 0 &&
          domain.compare(other, version) < 0 &&
          line !== releaseLine(current, rule.segment) &&
          line !== releaseLine(version, rule.segment)
        );
      });
      if (skipped === undefined) return true;
      block({
        reason: "jump-restricted",
        pair: [
          { purl: domain.purl, version: current },
          { purl: domain.purl, version },
        ],
        detail: `${domain.purl} may not skip a ${rule.segment} release; ${version} skips ${skipped}.`,
        sources: [rule.source],
      });
      return false;
    });
  };

  const joint = (options.simultaneous ?? []).map((change) => ({
    source: change.source,
    indexes: change.purls.map((purl) => {
      const index = domains.findIndex((domain) => domain.purl === identityOf(purl));
      if (index < 0) throw new TypeError(`Simultaneous change names unknown component ${purl}.`);
      return index;
    }),
  }));

  function* neighbors(tuple: readonly string[]): Generator<Edge> {
    for (let index = 0; index < domains.length; index++) {
      for (const version of forward(index, tuple)) yield { tuple: replaceAt(tuple, index, version), changed: [index] };
    }
    for (const change of joint) {
      let partial: (readonly string[])[] = [tuple];
      for (const index of change.indexes) {
        const versions = forward(index, tuple);
        partial = partial.flatMap((next) => versions.map((version) => replaceAt(next, index, version)));
      }
      for (const next of partial) yield { tuple: next, changed: change.indexes, permission: change.source };
    }
  }

  let published = true;
  for (const domain of domains) {
    if (domain.target === undefined) continue;
    const pair = [{ purl: domain.purl, version: domain.target }];
    if (!domain.component.versions.includes(domain.target)) {
      published = false;
      block({
        reason: "unpublished-target",
        pair,
        detail: `${domain.target} is not in the supplied published versions of ${domain.purl}.`,
        sources: [],
      });
    } else if (domain.compare(domain.target, domain.start) < 0) {
      block({
        reason: "downgrade",
        pair,
        detail: `Upgrade paths only move forward from ${domain.start}.`,
        sources: [],
      });
    }
  }

  const reached = (tuple: readonly string[]) =>
    domains.every((domain, index) => domain.target === undefined || tuple[index] === domain.target);

  const origin: State = { tuple: domains.map((domain) => domain.start), touched: new Set() };
  const seen = new Set([`${origin.tuple.join("\u0000")}|`]);
  const queue: State[] = [origin];
  const goals: State[] = [];
  let visitedStates = 0;
  let exhausted = false;
  // Breadth-first over (tuple, touched components): the first goal per touched set is its shortest route.
  search: for (let head = 0; head < queue.length; head++) {
    const state = queue[head]!;
    visitedStates++;
    if (reached(state.tuple)) {
      goals.push(state);
      continue;
    }
    if (!published) break;
    for (const edge of neighbors(state.tuple)) {
      const touched = new Set([...state.touched, ...edge.changed]);
      const key = `${edge.tuple.join("\u0000")}|${[...touched].sort((a, b) => a - b).join(",")}`;
      if (seen.has(key)) continue;
      // Evaluate both checks so every failure of a rejected transition is explained.
      const supported = supportAllows(edge.tuple);
      if (compatible(edge.tuple) === null || !supported) continue;
      if (seen.size >= maxStates) {
        exhausted = true;
        break search;
      }
      seen.add(key);
      queue.push({ tuple: edge.tuple, touched, parent: state, edge });
    }
  }
  // Goals already queued when the budget ran out are still valid routes.
  if (exhausted) {
    for (const state of queue.slice(visitedStates)) if (reached(state.tuple)) goals.push(state);
  }

  const toPath = (goal: State): Omit<UpgradePath, "objectives"> => {
    const steps: UpgradePathStep[] = [];
    for (let state = goal; state.parent && state.edge; state = state.parent) {
      const from = state.parent.tuple;
      const edge = state.edge;
      const jumps = edge.changed.flatMap((index) => {
        const rule = domains[index]!.component.noSkip;
        return rule
          ? [{ detail: `${domains[index]!.purl} skips no ${rule.segment} release.`, source: rule.source }]
          : [];
      });
      steps.unshift({
        from: selections(from),
        to: selections(state.tuple),
        changes: edge.changed.map((index) => ({
          purl: domains[index]!.purl,
          from: from[index]!,
          to: state.tuple[index]!,
        })),
        evidence: [
          ...compatible(state.tuple)!,
          ...jumps,
          ...(edge.permission ? [{ detail: "Documented joint change.", source: edge.permission }] : []),
        ],
      });
    }
    return {
      stepCount: steps.length,
      changedComponents: [...goal.touched].sort((a, b) => a - b).map((index) => domains[index]!.purl),
      steps,
    };
  };

  // Goals are in breadth-first, canonical neighbor order, so stable sorting keeps ties deterministic.
  const paths: UpgradePath[] = [];
  if (goals.length) {
    const depth = (state: State): number => (state.parent ? 1 + depth(state.parent) : 0);
    const rank = (first: (state: State) => number, then: (state: State) => number) =>
      [...goals].sort((a, b) => first(a) - first(b) || then(a) - then(b))[0]!;
    const size = (state: State) => state.touched.size;
    const quickest = rank(depth, size);
    const narrowest = rank(size, depth);
    if (quickest === narrowest) paths.push({ objectives: ["shortest", "fewest-changes"], ...toPath(quickest) });
    else {
      paths.push({ objectives: ["shortest"], ...toPath(quickest) });
      paths.push({ objectives: ["fewest-changes"], ...toPath(narrowest) });
    }
  }

  const sortedBlockers = [...blockers.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, value]) => value);
  const gaps = sortedBlockers.some((entry) =>
    ["missing-evidence", "unknown-support", "unpublished-target"].includes(entry.reason),
  );
  const status: UpgradePathsResult["status"] = paths.length
    ? "found"
    : exhausted
      ? "budget-exhausted"
      : gaps
        ? "insufficient-evidence"
        : "no-route";
  const reason = {
    found: `Found a route in ${paths[0]?.stepCount} step(s).`,
    "no-route": "No permitted sequence of documented transitions reaches the target.",
    "insufficient-evidence": "No evidenced route reaches the target; missing evidence could hide one.",
    "budget-exhausted": `Search stopped at the budget of ${maxStates} states before reaching the target.`,
  }[status];

  return {
    schemaVersion: "ebb.upgrade-paths.v1",
    query: {
      asOf,
      start: selections(origin.tuple),
      target: domains.flatMap(({ purl, target: version }) => (version === undefined ? [] : [{ purl, version }])),
      allowUnsupportedIntermediates: allowUnsupported,
      maxStates,
      evidence,
      scope,
      observedAt,
    },
    status,
    reason,
    complete: !exhausted && !gaps,
    startSupport: domains.map(({ purl, start: version }) => {
      const entry = unsupported.get(`${purl}@${version}`);
      return {
        purl,
        version,
        support: !entry ? "supported" : entry.reason === "support-ended" ? "expired" : "unknown",
      };
    }),
    paths,
    blockers: sortedBlockers,
    visitedStates,
  };
}
