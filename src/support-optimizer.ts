import {
  bundledCompatibilityTables,
  type CompatibilityRow,
  type CompatibilityTable,
  type EvidenceFilter,
} from "./compat.js";
import { EbbError } from "./errors.js";
import { supportedVersions } from "./pick-version.js";
import { normalizePurl, parsePurl, purlIdentity } from "./purl.js";
import { SCHEMES_BY_PURL_TYPE, type RegistryV2Rule } from "./registry.js";
import {
  type VersRange,
  formatVers,
  hasVersionScheme,
  parseVersLenient,
  validateVersVersions,
  versContains,
  versionScheme,
} from "./vers.js";

/** One documented support window with inclusive UTC calendar-day endpoints. */
export interface SupportOptimizerWindow {
  /** First supported UTC day (YYYY-MM-DD), inclusive. */
  readonly from: string;
  /** Last supported UTC day (YYYY-MM-DD), inclusive; null or omitted when the end is unknown. */
  readonly to?: string | null;
}

/** One component in the supplied search domain. */
export interface SupportOptimizerComponent {
  /** Canonical versionless Package URL of the component. */
  readonly purl: string;
  /** Evidenced published versions that bound the search domain. */
  readonly versions: readonly string[];
  /** Exact pinned version retained outside VERS filtering. */
  readonly pin?: string;
  /** Allowed canonical VERS range; pinned versions are retained even when outside it. */
  readonly vers?: string;
  /** Baseline version used only for the change-count tie breaker. */
  readonly current?: string;
  /** Explicit documented support windows keyed by exact version. Bounds are inclusive UTC days. */
  readonly windows?: Readonly<Record<string, readonly SupportOptimizerWindow[]>>;
  /** Versions a cited vendor source designates as long-term support. */
  readonly lts?: readonly string[];
}

/** Options for ranking compatible tuples by guaranteed support overlap. */
export interface SupportOptimizerOptions {
  /** Minimum guaranteed future support days required for the best tuple. */
  readonly minDays: number;
  /** Components and published versions that bound the search domain. */
  readonly components: readonly SupportOptimizerComponent[];
  /** Reference UTC day (YYYY-MM-DD); defaults to today's UTC day. */
  readonly asOf?: string;
  /** When true, only vendor-designated LTS candidates are admissible. Defaults to false. */
  readonly ltsOnly?: boolean;
  /** Maximum search states to visit before returning complete: false. Defaults to 10000. */
  readonly maxStates?: number;
  /** Custom lifecycle rules instead of the active data, for fixed-input evaluation. */
  readonly rules?: readonly RegistryV2Rule[];
  /** Custom compatibility tables instead of the bundled tables. */
  readonly tables?: readonly CompatibilityTable[];
  /** Compatibility evidence filter. Defaults to all kinds with documented precedence. */
  readonly evidence?: EvidenceFilter;
  /** Compatibility assertion scope. Defaults to runtime; `*` includes every scope. */
  readonly scope?: string;
  /** Observation cutoff UTC day (YYYY-MM-DD). When omitted, no observation cutoff is applied. */
  readonly observedAt?: string;
}

/** Reason a supplied candidate version could not enter the ranked search. */
export type SupportOptimizerUnknownReason =
  | "pin-not-published"
  | "outside-vers"
  | "invalid-version"
  | "lts-filtered"
  | "not-yet-supported"
  | "support-ended"
  | "no-active-window"
  | "unknown-release-line"
  | "unknown-end-date"
  | "no-support-window"
  | "missing-row"
  | "no-admissible-counterpart";

/** One excluded candidate and the reason it was retained as unknown. */
export interface SupportOptimizerUnknown {
  /** Canonical versionless Package URL of the candidate component. */
  readonly purl: string;
  /** Excluded candidate version. */
  readonly version: string;
  /** Machine-readable exclusion reason. */
  readonly reason: SupportOptimizerUnknownReason;
  /** Human-readable explanation of the exclusion. */
  readonly detail: string;
}

/** Kind of compatibility conflict found while pruning or validating candidates. */
export type SupportOptimizerConflictKind = "missing-row" | "missing-counterpart" | "contradictory-row";

/** One compatibility row conflict that removed a candidate or blocked a tuple. */
export interface SupportOptimizerConflict {
  /** Canonical versionless Package URL of the subject candidate. */
  readonly purl: string;
  /** Subject candidate version. */
  readonly version: string;
  /** Whether the row, counterpart or range evidence is missing or contradictory. */
  readonly kind: SupportOptimizerConflictKind;
  /** Related required component PURL, when the conflict names one. */
  readonly relatedPurl: string | null;
  /** Human-readable explanation of the conflicting constraint. */
  readonly detail: string;
}

/** One component version in a ranked tuple. */
export interface SupportOptimizerSelection {
  /** Canonical versionless Package URL. */
  readonly purl: string;
  /** Selected published version. */
  readonly version: string;
}

/** Component whose documented support ends first in the joint window. */
export interface SupportOptimizerLimitingComponent {
  /** Canonical versionless Package URL of the limiting component. */
  readonly purl: string;
  /** Selected version of the limiting component. */
  readonly version: string;
  /** Exclusive UTC day the guaranteed joint support ends. */
  readonly end: string;
}

/** One compatible tuple ranked by guaranteed continuous support. */
export interface SupportOptimizerTuple {
  /** One-based deterministic rank among returned tuples. */
  readonly rank: number;
  /** Canonical identity joining sorted `purl@version` selections with commas. */
  readonly identity: string;
  /** Selected component versions ordered by canonical PURL. */
  readonly versions: readonly SupportOptimizerSelection[];
  /** Whole UTC days from the evaluation day to the exclusive end of the joint window. */
  readonly guaranteedDays: number;
  /** Continuous half-open joint support window containing the evaluation day. */
  readonly window: {
    /** Inclusive UTC day the joint segment starts. */
    readonly start: string;
    /** Exclusive UTC day the joint segment ends. */
    readonly end: string;
  };
  /** First component whose documented support ends at the joint window end. */
  readonly limitingComponent: SupportOptimizerLimitingComponent;
  /** Number of selected component versions designated vendor LTS. */
  readonly ltsCount: number;
  /** Number of components whose selection differs from the supplied current version. */
  readonly changeCount: number;
}

/** Offline result ranking compatible version tuples by guaranteed shared support. */
export interface SupportOptimizerResult {
  /** Wire identifier of the support-optimizer profile. */
  readonly schemaVersion: "ebb.support-optimizer.v1";
  /** Normalized query and limits used for this evaluation. */
  readonly query: {
    /** Evaluation UTC day (YYYY-MM-DD). */
    readonly asOf: string;
    /** Minimum guaranteed future support days. */
    readonly minDays: number;
    /** Whether only vendor LTS candidates were admitted. */
    readonly ltsOnly: boolean;
    /** Maximum search states permitted. */
    readonly maxStates: number;
    /** Compatibility evidence filter requested. */
    readonly evidence: EvidenceFilter;
    /** Compatibility assertion scope requested. */
    readonly scope: string;
    /** Observation cutoff UTC day used for evidence, or null when no cutoff was applied. */
    readonly observedAt: string | null;
    /** Normalized search domain in caller order. */
    readonly components: readonly {
      /** Canonical versionless Package URL. */
      readonly purl: string;
      /** Published versions supplied in the domain. */
      readonly versions: readonly string[];
      /** Pinned version, or null. */
      readonly pin: string | null;
      /** Allowed VERS range, or null. */
      readonly vers: string | null;
      /** Baseline current version for change counting, or null. */
      readonly current: string | null;
    }[];
  };
  /** Feasible when a tuple meets minDays, infeasible when proven none does, unknown when incomplete. */
  readonly status: "feasible" | "infeasible" | "unknown";
  /** Human-readable summary of the result. */
  readonly reason: string;
  /** True only when search and evidence establish optimality over the supplied domain. */
  readonly complete: boolean;
  /** Highest-ranked tuple meeting minDays, or null. */
  readonly best: SupportOptimizerTuple | null;
  /** Compatible tuples with known continuous support, ranked deterministically. */
  readonly ranked: readonly SupportOptimizerTuple[];
  /** Candidate versions excluded from search with retained reasons. */
  readonly unknown: readonly SupportOptimizerUnknown[];
  /** Compatibility row conflicts found during candidate pruning. */
  readonly conflicts: readonly SupportOptimizerConflict[];
  /** Search states visited before completion or exhaustion. */
  readonly visitedStates: number;
}

interface Interval {
  readonly start: string;
  readonly end: string;
}

interface Candidate {
  readonly purl: string;
  readonly version: string;
  readonly windows: readonly Interval[];
  readonly lts: boolean;
}

interface CompiledRequirement {
  readonly purl: string;
  readonly range: VersRange;
  readonly vers: string;
}

interface ActiveRow {
  readonly row: CompatibilityRow;
  readonly id: string;
  readonly sourceId: string;
  readonly lineage: string;
  readonly subject: string;
  readonly subjectRange: VersRange;
  readonly kind: "documented" | "declared";
  readonly requirements: readonly CompiledRequirement[];
}

interface RequirementIssue {
  readonly kind: "missing-counterpart" | "contradictory-row";
  readonly relatedPurl: string;
  readonly detail: string;
}

interface EvaluatedTuple extends SupportOptimizerTuple {
  readonly _guaranteedDays: number;
  readonly _ltsCount: number;
  readonly _changeCount: number;
}

const MS_PER_DAY = 86_400_000;
const DEFAULT_MAX_STATES = 10_000;
const EVIDENCE_GAP_REASONS: ReadonlySet<SupportOptimizerUnknownReason> = new Set([
  "unknown-release-line",
  "unknown-end-date",
  "no-support-window",
  "missing-row",
]);

function requireDate(value: string, label: string): void {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    throw new EbbError(
      "invalid-date",
      `${label} must be a UTC calendar day (YYYY-MM-DD), received "${String(value)}".`,
    );
  }
  const day = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value) {
    throw new EbbError("invalid-date", `${label} must be a real UTC calendar day (YYYY-MM-DD), received "${value}".`);
  }
}

function addDays(date: string, days: number): string {
  const next = new Date(Date.parse(`${date}T00:00:00Z`) + days * MS_PER_DAY).toISOString();
  if (!/^\d{4}-\d{2}-\d{2}T/u.test(next)) {
    throw new EbbError("invalid-date", `Support window end ${date} + ${days} day(s) exceeds four-digit UTC days.`);
  }
  return next.slice(0, 10);
}

function diffDays(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_PER_DAY);
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function rangeMatches(range: VersRange, version: string): boolean {
  try {
    return versContains(range, version);
  } catch {
    return false;
  }
}

function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].sort(
    (left, right) => compareText(left.start, right.start) || compareText(left.end, right.end),
  );
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start <= last.end) {
      if (interval.end > last.end) merged[merged.length - 1] = { start: last.start, end: interval.end };
      continue;
    }
    merged.push({ ...interval });
  }
  return merged;
}

function activeInterval(windows: readonly Interval[], asOf: string): Interval | undefined {
  return windows.find((window) => window.start <= asOf && asOf < window.end);
}

function hashText(value: string): string {
  let digest = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    digest ^= value.charCodeAt(index);
    digest = Math.imul(digest, 0x01000193) >>> 0;
  }
  return digest.toString(16).padStart(8, "0");
}

function compileRows(
  tables: readonly CompatibilityTable[],
  asOf: string,
  observedAt: string | null,
  evidence: EvidenceFilter,
  scope: string,
): { bySubject: Map<string, ActiveRow[]>; tableSubjects: Set<string> } {
  const bySubject = new Map<string, ActiveRow[]>();
  const tableSubjects = new Set<string>();
  const compiledBySubject = new Map<string, ActiveRow[]>();
  for (const table of tables) {
    for (const row of table.rows) {
      const subject = purlIdentity(parsePurl(normalizePurl(row.subject)));
      tableSubjects.add(subject);
      const rowScope = row.scope ?? "runtime";
      if (scope !== "*" && rowScope !== scope) continue;
      const subjectRange = parseVersLenient(row.subjectVers);
      const requirements = row.requires.map((requirement) => ({
        purl: purlIdentity(parsePurl(normalizePurl(requirement.purl))),
        range: parseVersLenient(requirement.vers),
        vers: requirement.vers,
      }));
      const sourceText = row.source.id ?? row.source.lineage ?? row.source.url;
      const sourceId = row.source.id ?? `source-${hashText(row.source.url)}`;
      const lineage = row.source.lineage ?? row.source.id ?? row.source.url;
      const content = JSON.stringify({
        subject,
        subjectVers: formatVers(subjectRange),
        kind: row.kind,
        scope: rowScope,
        requires: requirements.map(({ purl, range }) => [purl, formatVers(range)]).sort(),
        source: [sourceText, row.source.url, row.source.title, row.source.accessedAt],
        note: row.note ?? null,
        effectiveFrom: row.effectiveFrom ?? null,
        effectiveTo: row.effectiveTo ?? null,
        effectiveAt: row.effectiveAt ?? null,
        observedAt: row.observedAt ?? null,
        revision: row.revision ?? null,
        supersedes: row.supersedes ?? null,
        withdrawn: row.withdrawn ?? false,
      });
      const id = row.id ?? `${sourceId}:${row.revision ?? hashText(content)}`;
      const compiled: ActiveRow = {
        row,
        id,
        sourceId,
        lineage,
        subject,
        subjectRange,
        kind: row.kind,
        requirements,
      };
      const bucket = compiledBySubject.get(subject) ?? [];
      bucket.push(compiled);
      compiledBySubject.set(subject, bucket);
    }
  }
  for (const [subject, rows] of compiledBySubject) {
    const superseded = new Set<ActiveRow>();
    const rejected = new Set<ActiveRow>();
    for (const entry of rows) {
      const reference = entry.row.supersedes;
      if (reference === undefined) continue;
      const sameLineage = rows.filter(
        (target) =>
          target !== entry &&
          target.lineage === entry.lineage &&
          (target.id === reference || target.row.revision === reference || target.sourceId === reference),
      );
      if (sameLineage.length) {
        for (const target of sameLineage) superseded.add(target);
        continue;
      }
      const otherLineage = rows.some(
        (target) =>
          target !== entry &&
          target.lineage !== entry.lineage &&
          (target.id === reference || target.row.revision === reference || target.sourceId === reference),
      );
      if (otherLineage) rejected.add(entry);
    }
    const active: ActiveRow[] = [];
    for (const entry of rows) {
      if (rejected.has(entry)) continue;
      if (entry.row.withdrawn === true) continue;
      if (entry.row.effectiveAt !== undefined && entry.row.effectiveAt !== asOf) continue;
      if (entry.row.effectiveFrom !== undefined && asOf < entry.row.effectiveFrom) continue;
      if (entry.row.effectiveTo !== undefined && asOf > entry.row.effectiveTo) continue;
      if (evidence !== "all" && entry.kind !== evidence) continue;
      const observed = entry.row.observedAt ?? entry.row.source.accessedAt;
      if (observedAt !== null && observed > observedAt) continue;
      if (superseded.has(entry)) continue;
      active.push(entry);
    }
    active.sort((left, right) => compareText(left.id, right.id));
    bySubject.set(subject, active);
  }
  return { bySubject, tableSubjects };
}

function applicableRows(
  rowsBySubject: ReadonlyMap<string, ActiveRow[]>,
  subject: string,
  version: string,
): ActiveRow[] {
  const covering = (rowsBySubject.get(subject) ?? []).filter((row) => rangeMatches(row.subjectRange, version));
  const documented = covering.filter((row) => row.kind === "documented");
  return documented.length > 0 ? documented : covering;
}

function componentScheme(
  component: SupportOptimizerComponent,
  type: string,
  rows: readonly ActiveRow[] | undefined,
): string {
  if (component.vers !== undefined) {
    try {
      const parsed = parseVersLenient(component.vers);
      if (hasVersionScheme(parsed.scheme)) return parsed.scheme;
    } catch {
      // Invalid VERS is reported below when parsing the supplied constraint.
    }
  }
  const rowScheme = rows?.[0]?.subjectRange.scheme;
  if (rowScheme !== undefined) return rowScheme;
  return SCHEMES_BY_PURL_TYPE[type]?.[0] ?? "semver";
}

function stringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string" && item.trim() !== "");
}

function validateVersion(version: string, scheme: string): string | undefined {
  try {
    versionScheme(scheme).compare(version, version);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function normalizeExplicitWindows(
  raw: readonly SupportOptimizerWindow[],
  purl: string,
  version: string,
  unknown: SupportOptimizerUnknown[],
): Interval[] | undefined {
  const intervals: Interval[] = [];
  let unknownEnd = false;
  for (const window of raw) {
    if (!window || typeof window !== "object") throw new TypeError("Support window entries must be objects.");
    if (typeof window.from !== "string") {
      throw new EbbError("invalid-date", `Support window for ${purl}@${version} is missing from.`);
    }
    requireDate(window.from, `Support window from for ${purl}@${version}`);
    if (window.to === undefined || window.to === null) {
      unknownEnd = true;
      continue;
    }
    requireDate(window.to, `Support window to for ${purl}@${version}`);
    if (window.from > window.to) {
      throw new EbbError(
        "invalid-date",
        `Support window for ${purl}@${version} ends before it starts (${window.from}..${window.to}).`,
      );
    }
    intervals.push({ start: window.from, end: addDays(window.to, 1) });
  }
  if (unknownEnd) {
    unknown.push({
      purl,
      version,
      reason: "unknown-end-date",
      detail: `A documented support window for ${purl}@${version} has no known end day.`,
    });
    return undefined;
  }
  return mergeIntervals(intervals);
}

function normalizeWindowSelection(
  windows: readonly Interval[],
  asOf: string,
  purl: string,
  version: string,
  unknown: SupportOptimizerUnknown[],
): readonly Interval[] | undefined {
  if (activeInterval(windows, asOf)) return windows;
  const hasFuture = windows.some((window) => window.start > asOf);
  const hasPast = windows.some((window) => window.end <= asOf);
  const reason: SupportOptimizerUnknownReason =
    hasFuture && !hasPast ? "not-yet-supported" : !hasFuture && hasPast ? "support-ended" : "no-active-window";
  const detail =
    reason === "not-yet-supported"
      ? `Documented support for ${purl}@${version} starts after ${asOf}.`
      : reason === "support-ended"
        ? `Documented support for ${purl}@${version} ended on or before ${asOf}.`
        : `Documented support windows for ${purl}@${version} do not cover ${asOf}.`;
  unknown.push({ purl, version, reason, detail });
  return undefined;
}

function compareTuples(left: EvaluatedTuple, right: EvaluatedTuple): number {
  if (left._guaranteedDays !== right._guaranteedDays) return right._guaranteedDays - left._guaranteedDays;
  if (left._ltsCount !== right._ltsCount) return right._ltsCount - left._ltsCount;
  if (left._changeCount !== right._changeCount) return left._changeCount - right._changeCount;
  return compareText(left.identity, right.identity);
}

/**
 * Ranks compatible version tuples from the supplied published-version domain by guaranteed
 * continuous documented support from `asOf`. Candidate support comes from explicit inclusive
 * windows or `pick-version` release lines; compatibility comes from `compat` rows with AND inside
 * a row and OR across alternatives. Incomplete evidence or an exhausted state budget returns
 * `complete: false`. Queries stay offline and never read the network.
 */
export function optimizeSupport(options: SupportOptimizerOptions): SupportOptimizerResult {
  if (!options || typeof options !== "object") throw new TypeError("optimizeSupport requires an options object.");
  if (!Array.isArray(options.components) || options.components.length === 0) {
    throw new TypeError("optimizeSupport requires at least one component in options.components.");
  }
  if (!Number.isSafeInteger(options.minDays) || options.minDays < 0) {
    throw new RangeError("options.minDays must be a non-negative integer.");
  }
  const maxStates = options.maxStates ?? DEFAULT_MAX_STATES;
  if (!Number.isSafeInteger(maxStates) || maxStates < 1) {
    throw new RangeError("options.maxStates must be a positive integer.");
  }
  const asOf = options.asOf ?? new Date().toISOString().slice(0, 10);
  requireDate(asOf, "options.asOf");
  const observedAt = options.observedAt ?? null;
  if (observedAt !== null) requireDate(observedAt, "options.observedAt");
  const evidence = options.evidence ?? "all";
  if (evidence !== "all" && evidence !== "documented" && evidence !== "declared") {
    throw new TypeError('options.evidence must be "all", "documented" or "declared".');
  }
  const scope = options.scope ?? "runtime";
  if (typeof scope !== "string" || scope.trim() === "") {
    throw new TypeError("options.scope must be a non-empty string.");
  }
  const ltsOnly = options.ltsOnly === true;
  const tables = options.tables ?? bundledCompatibilityTables();
  const { bySubject, tableSubjects } = compileRows(tables, asOf, observedAt, evidence, scope);

  const unknown: SupportOptimizerUnknown[] = [];
  const conflicts: SupportOptimizerConflict[] = [];
  const normalizedComponents: {
    purl: string;
    versions: readonly string[];
    pin: string | null;
    vers: string | null;
    current: string | null;
    candidates: Candidate[];
  }[] = [];
  const componentByPurl = new Map<
    string,
    {
      component: SupportOptimizerComponent;
      purl: string;
      versions: readonly string[];
      domain: Candidate[];
    }
  >();

  for (const component of options.components) {
    if (!component || typeof component !== "object") throw new TypeError("Each component must be an object.");
    if (typeof component.purl !== "string" || component.purl.trim() === "") {
      throw new TypeError("Each component purl must be a non-empty string.");
    }
    if (!stringArray(component.versions) || component.versions.length === 0) {
      throw new TypeError(`Component ${component.purl} versions must be a non-empty array of strings.`);
    }
    if (component.lts !== undefined && !stringArray(component.lts)) {
      throw new TypeError(`Component ${component.purl} lts must be an array of non-empty strings.`);
    }
    if (component.current !== undefined && (typeof component.current !== "string" || component.current.trim() === "")) {
      throw new TypeError(`Component ${component.purl} current must be a non-empty string.`);
    }
    const parsedPurl = parsePurl(normalizePurl(component.purl));
    const purl = purlIdentity(parsedPurl);
    if (componentByPurl.has(purl)) throw new EbbError("invalid-purl", `Duplicate component PURL "${purl}".`);
    const versions = [...new Set(component.versions as readonly string[])];
    const scheme = componentScheme(component, parsedPurl.type, bySubject.get(purl));
    const versText = component.vers;
    let versRange: VersRange | undefined;
    if (versText !== undefined) {
      if (typeof versText !== "string" || versText.trim() === "") {
        throw new TypeError(`Component ${purl} vers must be a non-empty string.`);
      }
      versRange = parseVersLenient(versText);
      validateVersVersions(versRange);
    }
    let selected: string[];
    if (component.pin !== undefined) {
      if (typeof component.pin !== "string" || component.pin.trim() === "") {
        throw new TypeError(`Component ${purl} pin must be a non-empty string.`);
      }
      if (!versions.includes(component.pin)) {
        unknown.push({
          purl,
          version: component.pin,
          reason: "pin-not-published",
          detail: `Pinned version ${component.pin} is not in the supplied published versions for ${purl}.`,
        });
        selected = [];
      } else selected = [component.pin];
    } else if (versRange !== undefined && versText !== undefined) {
      selected = [];
      for (const version of versions) {
        let matches = false;
        let invalid: string | undefined;
        try {
          matches = versContains(versRange, version);
        } catch (error) {
          invalid = error instanceof Error ? error.message : String(error);
        }
        if (invalid !== undefined) {
          unknown.push({
            purl,
            version,
            reason: "invalid-version",
            detail: `Version ${version} is not valid in scheme ${versRange.scheme}: ${invalid}`,
          });
          continue;
        }
        if (matches) selected.push(version);
        else {
          unknown.push({
            purl,
            version,
            reason: "outside-vers",
            detail: `Version ${version} does not satisfy ${versText}.`,
          });
        }
      }
    } else selected = [...versions];

    const ltsSet = component.lts === undefined ? undefined : new Set(component.lts);
    const explicitWindows = component.windows;
    if (
      explicitWindows !== undefined &&
      (typeof explicitWindows !== "object" || explicitWindows === null || Array.isArray(explicitWindows))
    ) {
      throw new TypeError(`Component ${purl} windows must be an object keyed by version.`);
    }
    const candidates: Candidate[] = [];
    let supportedLines: ReturnType<typeof supportedVersions> | undefined;
    for (const version of selected) {
      const invalid = validateVersion(version, scheme);
      if (invalid !== undefined) {
        unknown.push({
          purl,
          version,
          reason: "invalid-version",
          detail: `Version ${version} is not valid in scheme ${scheme}: ${invalid}`,
        });
        continue;
      }
      let windows: readonly Interval[] | undefined;
      let lts = ltsSet?.has(version) ?? false;
      if (ltsOnly && (ltsSet !== undefined || explicitWindows !== undefined) && !lts) {
        unknown.push({
          purl,
          version,
          reason: "lts-filtered",
          detail: `Version ${purl}@${version} is not designated long-term support by a cited vendor source.`,
        });
        continue;
      }
      if (explicitWindows !== undefined) {
        const raw = explicitWindows[version];
        if (raw !== undefined && !Array.isArray(raw)) {
          throw new TypeError(`Component ${purl} windows for ${version} must be an array.`);
        }
        if (!raw || raw.length === 0) {
          unknown.push({
            purl,
            version,
            reason: "no-support-window",
            detail: `No documented support window was supplied for ${purl}@${version}.`,
          });
          continue;
        }
        windows = normalizeExplicitWindows(raw, purl, version, unknown);
      } else {
        supportedLines ??= supportedVersions(purl, {
          asOf,
          ...(options.rules !== undefined ? { rules: options.rules } : {}),
        });
        const matches = supportedLines.lines.filter((entry) => {
          try {
            return versContains(entry.vers, version);
          } catch {
            return false;
          }
        });
        const line = matches.find((entry) => entry.id !== "*") ?? matches[0];
        if (!line) {
          unknown.push({
            purl,
            version,
            reason: "unknown-release-line",
            detail: `No release line covers ${purl}@${version} as of ${asOf}: ${supportedLines.reason}`,
          });
          continue;
        }
        if (ltsSet === undefined) lts = line.lts === true;
        if (ltsOnly && !lts) {
          unknown.push({
            purl,
            version,
            reason: "lts-filtered",
            detail: `Version ${purl}@${version} is not designated long-term support by a cited vendor source.`,
          });
          continue;
        }
        if (line.endDate === null) {
          unknown.push({
            purl,
            version,
            reason: "unknown-end-date",
            detail: `Release line ${line.id} for ${purl}@${version} has no documented end day.`,
          });
          continue;
        }
        if (line.releaseDate !== undefined && line.releaseDate > asOf) {
          unknown.push({
            purl,
            version,
            reason: "not-yet-supported",
            detail: `Release line ${line.id} for ${purl}@${version} starts on ${line.releaseDate} after ${asOf}.`,
          });
          continue;
        }
        if (line.endDate <= asOf) {
          unknown.push({
            purl,
            version,
            reason: "support-ended",
            detail: `Release line ${line.id} for ${purl}@${version} ended at ${line.endDate} on or before ${asOf}.`,
          });
          continue;
        }
        windows = [{ start: line.releaseDate ?? asOf, end: line.endDate }];
      }
      if (windows === undefined) continue;
      const activeWindows = normalizeWindowSelection(windows, asOf, purl, version, unknown);
      if (activeWindows === undefined) continue;
      candidates.push({ purl, version, windows: activeWindows, lts });
    }

    const entry = {
      component,
      purl,
      versions,
      domain: candidates,
    };
    componentByPurl.set(purl, entry);
    normalizedComponents.push({
      purl,
      versions,
      pin: component.pin ?? null,
      vers: component.vers ?? null,
      current: component.current ?? null,
      candidates,
    });
  }

  // Drop subject versions that have table rows for the package but no active covering row.
  for (const entry of componentByPurl.values()) {
    if (!tableSubjects.has(entry.purl)) continue;
    const remaining: Candidate[] = [];
    for (const candidate of entry.domain) {
      const rows = applicableRows(bySubject, entry.purl, candidate.version);
      if (rows.length > 0) {
        remaining.push(candidate);
        continue;
      }
      const detail = `No active compatibility row covers ${entry.purl}@${candidate.version}.`;
      unknown.push({ purl: entry.purl, version: candidate.version, reason: "missing-row", detail });
      conflicts.push({
        purl: entry.purl,
        version: candidate.version,
        kind: "missing-row",
        relatedPurl: null,
        detail,
      });
    }
    entry.domain.splice(0, entry.domain.length, ...remaining);
  }

  const requirementsIssue = (
    row: ActiveRow,
    requirement: CompiledRequirement,
    domain: readonly Candidate[],
  ): RequirementIssue | undefined => {
    if (!domain.some((candidate) => rangeMatches(requirement.range, candidate.version))) {
      return {
        kind: "contradictory-row",
        relatedPurl: requirement.purl,
        detail: `Row ${row.id} requires ${requirement.purl} ${requirement.vers}, but no remaining candidate satisfies it.`,
      };
    }
    return undefined;
  };

  const rowIssues = (row: ActiveRow, domainLookup: (purl: string) => readonly Candidate[]) => {
    const issues: RequirementIssue[] = [];
    for (const requirement of row.requirements) {
      const target = componentByPurl.get(requirement.purl);
      if (!target) {
        issues.push({
          kind: "missing-counterpart",
          relatedPurl: requirement.purl,
          detail: `Row ${row.id} requires ${requirement.purl} ${requirement.vers}, which is not in the supplied component domain.`,
        });
        continue;
      }
      const issue = requirementsIssue(row, requirement, domainLookup(requirement.purl));
      if (issue) issues.push(issue);
    }
    return issues;
  };

  // Fixed-point pruning: a candidate survives only while some row alternative has an admissible counterpart.
  let changed = true;
  while (changed) {
    changed = false;
    for (const entry of componentByPurl.values()) {
      const remaining: Candidate[] = [];
      for (const candidate of entry.domain) {
        const rows = applicableRows(bySubject, entry.purl, candidate.version);
        if (rows.length === 0) {
          remaining.push(candidate);
          continue;
        }
        const failed: RequirementIssue[] = [];
        let satisfiable = false;
        for (const row of rows) {
          const issues = rowIssues(row, (purl) => componentByPurl.get(purl)?.domain ?? []);
          if (issues.length === 0) {
            satisfiable = true;
            continue;
          }
          failed.push(...issues);
        }
        for (const issue of failed) {
          conflicts.push({
            purl: entry.purl,
            version: candidate.version,
            kind: issue.kind,
            relatedPurl: issue.relatedPurl,
            detail: issue.detail,
          });
        }
        if (satisfiable) {
          remaining.push(candidate);
          continue;
        }
        changed = true;
        unknown.push({
          purl: entry.purl,
          version: candidate.version,
          reason: "no-admissible-counterpart",
          detail: `No compatibility row alternative admits an admissible counterpart for ${entry.purl}@${candidate.version}.`,
        });
      }
      entry.domain.splice(0, entry.domain.length, ...remaining);
    }
  }

  const validateTuple = (selections: readonly Candidate[]): boolean => {
    const versionByPurl = new Map(selections.map((candidate) => [candidate.purl, candidate.version]));
    for (const candidate of selections) {
      const rows = applicableRows(bySubject, candidate.purl, candidate.version);
      if (rows.length === 0) {
        if (tableSubjects.has(candidate.purl)) return false;
        continue;
      }
      const satisfied = rows.some((row) =>
        row.requirements.every((requirement) => {
          const version = versionByPurl.get(requirement.purl);
          return version !== undefined && rangeMatches(requirement.range, version);
        }),
      );
      if (!satisfied) return false;
    }
    return true;
  };

  const tuples: EvaluatedTuple[] = [];
  const order = [...componentByPurl.values()]
    .sort((left, right) => left.domain.length - right.domain.length || compareText(left.purl, right.purl))
    .map((entry) => entry.purl);
  const partial = new Map<string, Candidate>();
  let visitedStates = 0;
  let exhausted = false;

  const evaluate = (selections: readonly Candidate[]): EvaluatedTuple | undefined => {
    const intervals: { candidate: Candidate; interval: Interval }[] = [];
    for (const candidate of selections) {
      const interval = activeInterval(candidate.windows, asOf);
      if (!interval) return undefined;
      intervals.push({ candidate, interval });
    }
    let start = intervals[0]!.interval.start;
    let end = intervals[0]!.interval.end;
    for (const entry of intervals) {
      if (entry.interval.start > start) start = entry.interval.start;
      if (entry.interval.end < end) end = entry.interval.end;
    }
    if (start >= end || asOf >= end) return undefined;
    const guaranteedDays = diffDays(asOf, end);
    const limiting = intervals
      .filter((entry) => entry.interval.end === end)
      .map((entry) => entry.candidate)
      .sort((left, right) => compareText(left.purl, right.purl))[0]!;
    const ordered = [...selections].sort((left, right) => compareText(left.purl, right.purl));
    let ltsCount = 0;
    let changeCount = 0;
    for (const candidate of ordered) {
      if (candidate.lts) ltsCount++;
      const current = componentByPurl.get(candidate.purl)?.component.current;
      if (current !== undefined && current !== candidate.version) changeCount++;
    }
    const identity = ordered.map((candidate) => `${candidate.purl}@${candidate.version}`).join(",");
    return {
      rank: 0,
      identity,
      versions: ordered.map(({ purl, version }) => ({ purl, version })),
      guaranteedDays,
      window: { start, end },
      limitingComponent: { purl: limiting.purl, version: limiting.version, end },
      ltsCount,
      changeCount,
      _guaranteedDays: guaranteedDays,
      _ltsCount: ltsCount,
      _changeCount: changeCount,
    };
  };

  const search = (index: number): void => {
    if (exhausted) return;
    if (visitedStates >= maxStates) {
      exhausted = true;
      return;
    }
    visitedStates++;
    if (index === order.length) {
      const selections = order.map((purl) => partial.get(purl)!);
      if (!validateTuple(selections)) return;
      const tuple = evaluate(selections);
      if (tuple) tuples.push(tuple);
      return;
    }
    const purl = order[index]!;
    for (const candidate of componentByPurl.get(purl)?.domain ?? []) {
      if (exhausted) return;
      partial.set(purl, candidate);
      search(index + 1);
      if (exhausted) return;
    }
    partial.delete(purl);
  };

  if (order.every((purl) => (componentByPurl.get(purl)?.domain.length ?? 0) > 0)) search(0);

  tuples.sort(compareTuples);
  const ranked: SupportOptimizerTuple[] = tuples.map((tuple, index) => ({
    rank: index + 1,
    identity: tuple.identity,
    versions: tuple.versions,
    guaranteedDays: tuple.guaranteedDays,
    window: tuple.window,
    limitingComponent: tuple.limitingComponent,
    ltsCount: tuple.ltsCount,
    changeCount: tuple.changeCount,
  }));
  const top = ranked[0];
  const best = top && top.guaranteedDays >= options.minDays ? top : null;

  const dedupeAndSortUnknown = (): SupportOptimizerUnknown[] => {
    const seen = new Set<string>();
    const result: SupportOptimizerUnknown[] = [];
    for (const entry of unknown) {
      const key = `${entry.purl}\u0000${entry.version}\u0000${entry.reason}\u0000${entry.detail}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(entry);
    }
    return result.sort(
      (left, right) =>
        compareText(left.purl, right.purl) ||
        compareText(left.version, right.version) ||
        compareText(left.reason, right.reason) ||
        compareText(left.detail, right.detail),
    );
  };
  const dedupeAndSortConflicts = (): SupportOptimizerConflict[] => {
    const seen = new Set<string>();
    const result: SupportOptimizerConflict[] = [];
    for (const entry of conflicts) {
      const key = [entry.purl, entry.version, entry.kind, entry.relatedPurl ?? "", entry.detail].join("\u0000");
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(entry);
    }
    return result.sort(
      (left, right) =>
        compareText(left.purl, right.purl) ||
        compareText(left.version, right.version) ||
        compareText(left.kind, right.kind) ||
        compareText(left.relatedPurl ?? "", right.relatedPurl ?? "") ||
        compareText(left.detail, right.detail),
    );
  };

  const sortedUnknown = dedupeAndSortUnknown();
  const sortedConflicts = dedupeAndSortConflicts();
  const incompleteEvidence =
    sortedUnknown.some((entry) => EVIDENCE_GAP_REASONS.has(entry.reason)) ||
    sortedConflicts.some((entry) => entry.kind === "missing-row" || entry.kind === "missing-counterpart");
  const complete = !exhausted && !incompleteEvidence;
  const status: SupportOptimizerResult["status"] = best ? "feasible" : complete ? "infeasible" : "unknown";
  let reason: string;
  if (best) {
    reason = complete
      ? `Best tuple guarantees ${best.guaranteedDays} continuous support days from ${asOf}.`
      : exhausted
        ? `Search stopped after ${maxStates} visited states; best found tuple guarantees ${best.guaranteedDays} days but optimality is not proven.`
        : `Best tuple guarantees ${best.guaranteedDays} continuous support days from ${asOf}, but evidence gaps preclude an optimality guarantee.`;
  } else if (exhausted) {
    reason = `Search stopped after ${maxStates} visited states before finding a tuple meeting the minimum of ${options.minDays} days.`;
  } else if (incompleteEvidence) {
    reason = `No tuple meeting the minimum of ${options.minDays} days was found, and evidence gaps preclude an optimality guarantee.`;
  } else if (top) {
    reason = `No complete tuple provides at least ${options.minDays} guaranteed days; the best overlap is ${top.guaranteedDays} days.`;
  } else {
    reason = `No complete compatible tuple has documented support on ${asOf}.`;
  }

  return {
    schemaVersion: "ebb.support-optimizer.v1",
    query: {
      asOf,
      minDays: options.minDays,
      ltsOnly,
      maxStates,
      evidence,
      scope,
      observedAt,
      components: normalizedComponents.map(({ purl, versions, pin, vers, current }) => ({
        purl,
        versions,
        pin,
        vers,
        current,
      })),
    },
    status,
    reason,
    complete,
    best,
    ranked,
    unknown: sortedUnknown,
    conflicts: sortedConflicts,
    visitedStates,
  };
}
