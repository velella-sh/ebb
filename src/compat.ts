import { readdirSync, readFileSync } from "node:fs";
import { EbbError } from "./errors.js";
import { purlIdentity } from "./purl.js";
import { formatVers, parseVers, type VersRange, versContains, versionScheme } from "./vers.js";

/** One version range required by the subject. */
export interface CompatibilityRequirement {
  readonly purl: string;
  readonly vers: string;
}

export interface CompatibilitySource {
  readonly url: string;
  readonly title: string;
  readonly accessedAt: string;
  /** Stable identifier for this source when the URL is not the desired identifier. */
  readonly id?: string;
  /** Revisions supersede only earlier revisions within the same source lineage. */
  readonly lineage?: string;
}

export interface CompatibilityRow {
  readonly subject: string;
  readonly subjectVers: string;
  readonly requires: readonly CompatibilityRequirement[];
  readonly kind: "documented" | "declared";
  readonly source: CompatibilitySource;
  readonly note?: string;
  /** Stable identifier for this evidence claim. */
  readonly id?: string;
  /** Assertion scope, e.g. `runtime` or a deployment environment. Defaults to `runtime`. */
  readonly scope?: string;
  /** First effective UTC calendar day (inclusive) for this claim. */
  readonly effectiveFrom?: string;
  /** Last effective UTC calendar day (inclusive) for this claim. */
  readonly effectiveTo?: string;
  /** Single effective UTC calendar day when the claim is a point assertion. */
  readonly effectiveAt?: string;
  /** UTC calendar day this revision was observed; source.accessedAt remains the observation day of the source. */
  readonly observedAt?: string;
  /** Revision label within the source lineage. */
  readonly revision?: string;
  /** Earlier claim id or revision within the same source lineage that this revision replaces. */
  readonly supersedes?: string;
  /** Marks a withdrawal or retraction of this claim. */
  readonly withdrawn?: boolean;
}

export interface CompatibilityTable {
  readonly $schema?: string;
  readonly schemaVersion: "ebb.compat.v1";
  readonly rows: readonly CompatibilityRow[];
}

export type EvidenceKind = "documented" | "declared";
export type EvidenceFilter = EvidenceKind | "all";

export interface EvidenceQueryOptions {
  /** Restrict the query to one assertion kind. Defaults to all kinds with legacy documented precedence. */
  readonly evidence?: EvidenceFilter;
  /** Alias for {@link evidence}. */
  readonly kind?: EvidenceFilter;
  /** Assertion scope. Defaults to `runtime`; `*` includes every scope. */
  readonly scope?: string;
  /** Effective snapshot day (YYYY-MM-DD): claims are evaluated on this day, separately from observation. */
  readonly asOf?: string | null;
  /** Observation cutoff day (YYYY-MM-DD): claims observed after it are not known to the query. */
  readonly observedAt?: string | null;
}

export interface EvidenceQuery extends EvidenceQueryOptions {
  readonly subject: string;
  readonly version: string;
  readonly runtime: string;
  readonly runtimeVersion: string;
}

export type EvidenceDisposition =
  | "accepted"
  | "rejected"
  | "superseded"
  | "withdrawn"
  | "filtered"
  | "not-effective"
  | "unobserved"
  | "out-of-range"
  | "unresolved";

export interface EvidenceClaimDecision {
  readonly id: string;
  readonly group: string;
  readonly sourceId: string;
  readonly sourceLineage: string;
  readonly kind: EvidenceKind;
  readonly subject: string;
  readonly subjectVers: string;
  readonly scope: string;
  readonly runtime: string;
  readonly runtimeVers: string;
  readonly observedAt: string;
  readonly effectiveFrom: string | null;
  readonly effectiveTo: string | null;
  readonly revision: string | null;
  readonly supersedes: string | null;
  readonly supports: boolean | null;
  readonly disposition: EvidenceDisposition;
  readonly reason: string;
}

export interface EvidenceResolution {
  readonly schemaVersion: "ebb.evidence-resolution.v1";
  readonly query: {
    readonly subject: string;
    readonly version: string;
    readonly runtime: string;
    readonly runtimeVersion: string;
    readonly evidence: EvidenceFilter;
    readonly scope: string;
    readonly asOf: string | null;
    readonly observedAt: string | null;
  };
  readonly status: "supported" | "not-supported" | "unknown" | "unresolved";
  readonly reason: string;
  readonly sourceIds: readonly string[];
  readonly supporting: readonly string[];
  readonly opposing: readonly string[];
  readonly accepted: readonly EvidenceClaimDecision[];
  readonly rejected: readonly EvidenceClaimDecision[];
  readonly unresolved: readonly EvidenceClaimDecision[];
}

export interface ArchivedObservation {
  readonly observedAt: string;
  readonly tables: readonly CompatibilityTable[];
  /** Optional effective day for replaying a historical snapshot; defaults to the observation day. */
  readonly asOf?: string;
}

export interface EvidenceReplayResult {
  readonly query: EvidenceQuery;
  readonly observations: readonly { readonly observedAt: string; readonly resolution: EvidenceResolution }[];
}

export type GpuOs = "linux" | "windows";

export interface GpuCompatibilityQuery {
  /** `pkg:pypi/torch`, `pkg:pypi/tensorflow` or `pkg:pypi/tensorflow-gpu`. */
  readonly subject: `pkg:pypi/${string}`;
  readonly version: string;
  readonly os: GpuOs;
  /** Official build variant such as `cu121`, or `cpu`. */
  readonly build?: string;
  /** NVIDIA driver version. Without it the answer lists requirements only. */
  readonly driver?: string;
  /** CUDA runtime or local toolkit, as `major.minor`. */
  readonly cuda?: string;
  readonly cudnn?: string;
}

export interface GpuCompatibilityEvidence {
  readonly rowId: string;
  readonly source: CompatibilitySource;
}

export interface GpuCompatibilityResult {
  readonly schemaVersion: "ebb.gpu-compatibility.v1";
  readonly query: {
    readonly subject: string;
    readonly version: string;
    readonly os: GpuOs;
    readonly build: string | null;
    readonly driver: string | null;
    readonly cuda: string | null;
    readonly cudnn: string | null;
  };
  readonly status: "supported" | "not-supported" | "not-required" | "unknown";
  readonly reason: string;
  readonly requirement: {
    readonly cuda: string;
    readonly cudnn: string | null;
    /** `bundled` ships the CUDA runtime in the wheel; `tested-configuration` is a tested local toolkit tuple. */
    readonly runtime: "bundled" | "tested-configuration";
  } | null;
  readonly driver: { readonly minimum: string; readonly mode: "toolkit" | "minor-version" } | null;
  readonly caveats: readonly string[];
  readonly evidence: readonly GpuCompatibilityEvidence[];
}

const CUDA = "pkg:generic/nvidia/cuda";
const CUDNN = "pkg:generic/nvidia/cudnn";
const DRIVER = "pkg:generic/nvidia/driver";
const DOTTED = /^\d+(?:\.\d+){0,3}$/u;
const HARDWARE = "GPU architecture and hardware support are not evaluated.";
const MINOR = [
  "Minor version compatibility has a limited feature set; newer features can require a newer driver.",
  "Applications that compile to PTX need the driver that ships with their toolkit or newer.",
];

function requirementVers(row: CompatibilityRow, purl: string): string | undefined {
  return row.requires.find((entry) => entry.purl === purl)?.vers;
}

/** The exact version of an equality requirement such as `vers:intdot/12.1`. */
function exactRequirement(row: CompatibilityRow, purl: string): string | undefined {
  return requirementVers(row, purl)?.replace(/^vers:intdot\//u, "");
}

function versMatches(vers: string, version: string): boolean {
  return versContains(parseVers(vers), version);
}

function checkVersion(value: string | undefined, label: string): void {
  if (value !== undefined && !DOTTED.test(value))
    throw new EbbError("invalid-version", `Invalid ${label} version "${value}".`);
}

function isGpuQuery(query: object): query is GpuCompatibilityQuery {
  return "os" in query && "subject" in query;
}

function gpuSupports(rows: readonly CompatibilityRow[], query: GpuCompatibilityQuery): GpuCompatibilityResult {
  const subject = purlIdentity(query.subject);
  const { version, os } = query;
  if (os !== "linux" && os !== "windows")
    throw new EbbError("invalid-version", `Invalid os "${String(os)}"; expected linux or windows.`);
  checkVersion(query.driver, "driver");
  checkVersion(query.cuda, "CUDA");
  checkVersion(query.cudnn, "cuDNN");
  const build = query.build ?? null;
  const echo = {
    subject,
    version,
    os,
    build,
    driver: query.driver ?? null,
    cuda: query.cuda ?? null,
    cudnn: query.cudnn ?? null,
  };
  const evidence: GpuCompatibilityEvidence[] = [];
  const cite = (row: CompatibilityRow) => evidence.push({ rowId: row.id!, source: row.source });
  const answer = (
    status: GpuCompatibilityResult["status"],
    reason: string,
    extra: Partial<Pick<GpuCompatibilityResult, "requirement" | "driver" | "caveats">> = {},
  ): GpuCompatibilityResult => ({
    schemaVersion: "ebb.gpu-compatibility.v1",
    query: echo,
    status,
    reason,
    requirement: null,
    driver: null,
    caveats: [],
    ...extra,
    evidence,
  });

  if (build === "cpu") return answer("not-required", "a CPU-only build has no CUDA or driver requirement");

  const live = rows.filter((row) => row.withdrawn !== true && row.id?.startsWith("gpu-compatibility."));
  const framework = live.filter(
    (row) => purlIdentity(row.subject) === subject && versMatches(row.subjectVers, version),
  );
  if (!framework.length) return answer("unknown", "no official CUDA build or tested configuration covers this release");
  const torch = subject === "pkg:pypi/torch";
  // A torch scope is the build variant; its wheels cover Linux and Windows. A TensorFlow scope is the OS.
  const matching = framework.filter((row) =>
    torch ? build === null || row.scope === build : row.scope === os && build === null,
  );
  const tuple = matching.filter(
    (row) =>
      (query.cuda === undefined || versMatches(requirementVers(row, CUDA)!, query.cuda)) &&
      (query.cudnn === undefined ||
        (requirementVers(row, CUDNN) !== undefined && versMatches(requirementVers(row, CUDNN)!, query.cudnn))),
  );
  if (!tuple.length)
    return answer("unknown", "this combination is not listed; an absent tested combination is inconclusive");
  if (tuple.length > 1) return answer("unknown", "several builds exist for this release; specify build or cuda");
  const row = tuple[0]!;
  cite(row);
  const cuda = exactRequirement(row, CUDA)!;
  const needs: NonNullable<GpuCompatibilityResult["requirement"]> = {
    cuda,
    cudnn: exactRequirement(row, CUDNN) ?? null,
    runtime: torch ? "bundled" : "tested-configuration",
  };

  const nvidia = live.filter((entry) => purlIdentity(entry.subject) === CUDA && versMatches(entry.subjectVers, cuda));
  const toolkit = nvidia.find((entry) => entry.scope === `${os}-toolkit`);
  const minor = nvidia.find((entry) => entry.scope === `${os}-minor`);
  const minimum = (entry: CompatibilityRow) => requirementVers(entry, DRIVER)!.replace(/^vers:intdot\/>=/u, "");
  const floor = minor ?? toolkit;
  if (!floor)
    return answer("unknown", `no NVIDIA driver minimum is documented for CUDA ${cuda}`, { requirement: needs });
  const fallback = { minimum: minimum(floor), mode: minor ? ("minor-version" as const) : ("toolkit" as const) };

  if (query.driver === undefined) {
    cite(floor);
    return answer("unknown", "no driver version was supplied", { requirement: needs, driver: fallback });
  }
  if (toolkit && versMatches(requirementVers(toolkit, DRIVER)!, query.driver)) {
    cite(toolkit);
    return answer("supported", "the driver meets the toolkit's documented minimum", {
      requirement: needs,
      driver: { minimum: minimum(toolkit), mode: "toolkit" },
      caveats: [HARDWARE],
    });
  }
  cite(floor);
  if (minor && versMatches(requirementVers(minor, DRIVER)!, query.driver))
    return answer("supported", "the driver meets the minor version compatibility minimum of the CUDA release family", {
      requirement: needs,
      driver: fallback,
      caveats: [...MINOR, HARDWARE],
    });
  return answer("not-supported", `the driver is older than the documented minimum ${fallback.minimum}`, {
    requirement: needs,
    driver: fallback,
  });
}

type UnknownCompatibility = { readonly status: "unknown"; readonly resolution?: EvidenceResolution };

export type SupportResult =
  | UnknownCompatibility
  | {
      readonly status: "supported" | "not-supported";
      readonly row: CompatibilityRow;
      readonly resolution?: EvidenceResolution;
    };

export type FirstSupportingResult =
  | UnknownCompatibility
  | {
      readonly status: "supported";
      readonly version: string;
      readonly row: CompatibilityRow;
      readonly resolution?: EvidenceResolution;
    };

export interface JavascriptCompatibilityRuntime {
  readonly purl: string;
  readonly version: string;
}

export interface JavascriptCompatibilityQuery extends EvidenceQueryOptions {
  readonly subject: `pkg:npm/${string}`;
  readonly version: string;
  readonly runtimes: readonly JavascriptCompatibilityRuntime[];
}

export interface JavascriptCompatibilityConstraint {
  readonly purl: string;
  readonly version: string;
  readonly vers: string;
  readonly status: "matched" | "mismatched" | "missing";
}

export interface JavascriptCompatibilityCandidate {
  readonly rowId: string;
  readonly subject: string;
  readonly subjectVers: string;
  readonly kind: EvidenceKind;
  readonly source: CompatibilitySource;
  readonly status: "supported" | "not-supported" | "unknown";
  readonly constraints: readonly JavascriptCompatibilityConstraint[];
}

export interface JavascriptCompatibilityResult {
  readonly schemaVersion: "ebb.javascript-compatibility.v1";
  readonly query: {
    readonly subject: string;
    readonly version: string;
    readonly runtimes: readonly JavascriptCompatibilityRuntime[];
    readonly evidence: EvidenceFilter;
    readonly scope: string;
    readonly asOf: string | null;
    readonly observedAt: string | null;
  };
  readonly status: "supported" | "not-supported" | "unknown" | "unresolved";
  readonly reason: string;
  readonly acceptedRowIds: readonly string[];
  readonly rejectedRowIds: readonly string[];
  readonly candidates: readonly JavascriptCompatibilityCandidate[];
}

export interface DatabaseDriverCompatibilityQuery extends EvidenceQueryOptions {
  readonly subject: `pkg:maven/${string}`;
  readonly version: string;
  /** Queried JVM, database server and any additional compatibility axes. */
  readonly runtimes?: readonly JavascriptCompatibilityRuntime[];
  /** Alias for the JVM axis when not using runtimes. */
  readonly runtime?: JavascriptCompatibilityRuntime;
  /** Alias for the database server axis when not using runtimes. */
  readonly server?: JavascriptCompatibilityRuntime;
  /** Additional axes that must be documented by the same row. */
  readonly extraAxes?: readonly JavascriptCompatibilityRuntime[];
}

export type DatabaseDriverCompatibilityConstraint = JavascriptCompatibilityConstraint;
export type DatabaseDriverCompatibilityCandidate = JavascriptCompatibilityCandidate;

type WidenedCompatibilityQuery = Omit<DatabaseDriverCompatibilityQuery, "subject"> & {
  readonly subject: string;
};

export interface DatabaseDriverCompatibilityResult {
  readonly schemaVersion: "ebb.database-driver-compatibility.v1";
  readonly query: {
    readonly subject: string;
    readonly version: string;
    readonly runtimes: readonly JavascriptCompatibilityRuntime[];
    readonly evidence: EvidenceFilter;
    readonly scope: string;
    readonly asOf: string | null;
    readonly observedAt: string | null;
  };
  readonly status: "supported" | "not-supported" | "unknown" | "unresolved";
  readonly reason: string;
  readonly acceptedRowIds: readonly string[];
  readonly rejectedRowIds: readonly string[];
  readonly candidates: readonly DatabaseDriverCompatibilityCandidate[];
}

export type JointCompatibilityResult =
  | JavascriptCompatibilityResult
  | DatabaseDriverCompatibilityResult
  | KubernetesCompatibilityResult
  | GpuCompatibilityResult;

export interface KubernetesCompatibilityComponent {
  readonly purl: string;
  readonly version: string;
}

export interface KubernetesCompatibilityQuery extends EvidenceQueryOptions {
  /** Explicit kube-apiserver versions; two or more model a mixed HA control plane. */
  readonly apiServers: readonly (string | KubernetesCompatibilityComponent)[];
  /** Explicit dependent component versions to check against every supplied API server. */
  readonly components: readonly KubernetesCompatibilityComponent[];
}

export interface KubernetesCompatibilityConstraint {
  readonly purl: string;
  readonly version: string;
  readonly vers: string;
  readonly status: "matched" | "mismatched" | "missing";
}

export interface KubernetesCompatibilityCandidate {
  readonly rowId: string;
  readonly subject: string;
  readonly subjectVers: string;
  readonly kind: EvidenceKind;
  readonly source: CompatibilitySource;
  readonly status: "supported" | "not-supported" | "unknown";
  readonly constraints: readonly KubernetesCompatibilityConstraint[];
}

export interface KubernetesCompatibilityIntersection {
  readonly purl: string;
  readonly version: string;
  readonly vers: string | null;
  readonly status: "matched" | "mismatched" | "missing";
  readonly apiServers: readonly {
    readonly apiServer: string;
    readonly vers: string;
    readonly status: "matched" | "mismatched" | "missing";
  }[];
}

export interface KubernetesCompatibilityResult {
  readonly schemaVersion: "ebb.kubernetes-compatibility.v1";
  readonly query: {
    readonly apiServers: readonly string[];
    readonly components: readonly KubernetesCompatibilityComponent[];
    readonly evidence: EvidenceFilter;
    readonly scope: string;
    readonly asOf: string | null;
    readonly observedAt: string | null;
  };
  readonly status: "supported" | "not-supported" | "unknown" | "unresolved";
  readonly reason: string;
  readonly acceptedRowIds: readonly string[];
  readonly rejectedRowIds: readonly string[];
  readonly apiServerSkew: {
    readonly newest: string;
    readonly oldest: string;
    readonly span: number;
    readonly status: "matched" | "mismatched" | "unknown";
  };
  readonly intersections: readonly KubernetesCompatibilityIntersection[];
  readonly candidates: readonly KubernetesCompatibilityCandidate[];
}

interface CompiledRow {
  row: CompatibilityRow;
  subject: VersRange;
  subjectText: string;
  requirements: readonly { purl: string; range: VersRange; text: string }[];
  scope: string;
  kind: EvidenceKind;
  sourceId: string;
  lineage: string;
  id: string;
  group: string;
  observedAt: string;
}

/** A reader backed by an explicit set of compatibility tables. */
export interface CompatibilityReader {
  requirementsOf(purl: string, version: string): readonly CompatibilityRow[];
  supports(query: DatabaseDriverCompatibilityQuery): DatabaseDriverCompatibilityResult;
  supports(query: JavascriptCompatibilityQuery): JavascriptCompatibilityResult;
  supports(query: WidenedCompatibilityQuery): JavascriptCompatibilityResult | DatabaseDriverCompatibilityResult;
  supports(query: KubernetesCompatibilityQuery): KubernetesCompatibilityResult;
  supports(query: GpuCompatibilityQuery): GpuCompatibilityResult;
  supports(
    purl: string,
    version: string,
    runtimePurl: string,
    runtimeVersion: string,
    options?: EvidenceQueryOptions,
  ): SupportResult;
  firstSupporting(
    purl: string,
    runtimePurl: string,
    runtimeVersion: string,
    options?: EvidenceQueryOptions,
  ): FirstSupportingResult;
  resolve(query: EvidenceQuery): EvidenceResolution;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function hash(value: string): string {
  let digest = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    digest ^= value.charCodeAt(index);
    digest = Math.imul(digest, 0x01000193) >>> 0;
  }
  return digest.toString(16).padStart(8, "0");
}

function matches(range: VersRange, version: string): boolean {
  if (range.all) versionScheme(range.scheme).compare(version, version);
  return versContains(range, version);
}

function canUse(row: CompatibilityRow, runtime: string, version: string): boolean {
  if (row.kind === "documented") return true;
  if (runtime === "pkg:generic/nodejs") return /^v?\d+(?:\.\d+){0,2}(?:\+[\w.-]+)?$/.test(version);
  if (runtime === "pkg:generic/python") return /^\d+(?:\.\d+){0,2}$/.test(version);
  return true;
}

function isStableRuntime(runtime: string, version: string): boolean {
  if (runtime === "pkg:generic/nodejs") return /^v?\d+(?:\.\d+){0,2}(?:\+[\w.-]+)?$/.test(version);
  if (runtime === "pkg:generic/python") return /^\d+(?:\.\d+){0,2}$/.test(version);
  return !/(?:\d[-.]?(?:alpha|beta|preview|pre|dev|rc|a|b)\d*)(?:[-.+]|$)|\d-[A-Za-z]/i.test(version);
}

function compileRow(row: CompatibilityRow): CompiledRow {
  const scope = row.scope ?? "runtime";
  const sourceText = row.source.id ?? row.source.lineage ?? row.source.url;
  const sourceId = row.source.id ?? `source-${hash(row.source.url)}`;
  const lineage = row.source.lineage ?? row.source.id ?? row.source.url;
  const subject = parseVers(row.subjectVers);
  const subjectText = formatVers(subject);
  const requirements = row.requires.map(({ purl, vers }) => ({
    purl,
    range: parseVers(vers),
    text: formatVers(parseVers(vers)),
  }));
  const content = JSON.stringify({
    subject: purlIdentity(row.subject),
    subjectVers: subjectText,
    kind: row.kind,
    scope,
    requires: requirements.map(({ purl, text }) => [purl, text]).sort(),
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
  const id = row.id ?? `${sourceId}:${row.revision ?? hash(content)}`;
  const group = [
    purlIdentity(row.subject),
    subjectText,
    row.kind,
    scope,
    requirements
      .map(({ purl, text }) => `${purl}=${text}`)
      .sort()
      .join("&"),
  ].join("|");
  return {
    row,
    subject,
    subjectText,
    requirements,
    scope,
    kind: row.kind,
    sourceId,
    lineage,
    id,
    group,
    observedAt: row.observedAt ?? row.source.accessedAt,
  };
}

function compileTables(tables: readonly CompatibilityTable[]): CompiledRow[] {
  return tables.flatMap(({ rows }) => rows.map(compileRow));
}

function sortedCompiled(rows: readonly CompiledRow[]): CompiledRow[] {
  return [...rows].sort((left, right) => {
    if (left.id !== right.id) return left.id < right.id ? -1 : 1;
    if (left.group !== right.group) return left.group < right.group ? -1 : 1;
    if (left.sourceId !== right.sourceId) return left.sourceId < right.sourceId ? -1 : 1;
    return left.lineage < right.lineage ? -1 : left.lineage > right.lineage ? 1 : 0;
  });
}

function effectiveAt(row: CompatibilityRow, asOf: string | undefined): boolean {
  if (asOf === undefined) return true;
  if (row.effectiveAt !== undefined && asOf !== row.effectiveAt) return false;
  if (row.effectiveFrom !== undefined && asOf < row.effectiveFrom) return false;
  if (row.effectiveTo !== undefined && asOf > row.effectiveTo) return false;
  return true;
}

function specificity(compiled: CompiledRow): number {
  return compiled.subject.constraints.some(({ comparator }) => comparator === "=") ? 2 : 1;
}

interface ResolutionInternal {
  resolution: EvidenceResolution;
  rows: Map<string, CompatibilityRow>;
}

function resolveCompiled(compiled: readonly CompiledRow[], query: EvidenceQuery): ResolutionInternal {
  const subjectIdentity = purlIdentity(query.subject);
  const runtimeIdentity = purlIdentity(query.runtime);
  const evidence: EvidenceFilter = query.evidence ?? query.kind ?? "all";
  const scope = query.scope ?? "runtime";
  const asOf = query.asOf ?? undefined;
  const observedAt = query.observedAt ?? undefined;
  if (asOf !== undefined && !ISO_DATE.test(asOf)) throw new EbbError("invalid-date", `Invalid asOf date "${asOf}".`);
  if (observedAt !== undefined && !ISO_DATE.test(observedAt))
    throw new EbbError("invalid-date", `Invalid observedAt date "${observedAt}".`);
  const rowsById = new Map<string, CompatibilityRow>();
  const relevant = sortedCompiled(
    compiled.filter(
      (entry) =>
        purlIdentity(entry.row.subject) === subjectIdentity &&
        (scope === "*" || entry.scope === scope) &&
        entry.requirements.some(({ purl }) => purl === runtimeIdentity),
    ),
  );
  for (const entry of relevant) rowsById.set(entry.id, entry.row);
  const decisions = new Map<string, EvidenceClaimDecision>();
  const makeDecision = (
    entry: CompiledRow,
    disposition: EvidenceDisposition,
    reason: string,
    supports: boolean | null,
  ): EvidenceClaimDecision => ({
    id: entry.id,
    group: entry.group,
    sourceId: entry.sourceId,
    sourceLineage: entry.lineage,
    kind: entry.kind,
    subject: purlIdentity(entry.row.subject),
    subjectVers: entry.subjectText,
    scope: entry.scope,
    runtime: runtimeIdentity,
    runtimeVers: entry.requirements
      .filter(({ purl }) => purl === runtimeIdentity)
      .map(({ text }) => text)
      .sort()
      .join("&"),
    observedAt: entry.observedAt,
    effectiveFrom: entry.row.effectiveFrom ?? entry.row.effectiveAt ?? null,
    effectiveTo: entry.row.effectiveTo ?? entry.row.effectiveAt ?? null,
    revision: entry.row.revision ?? null,
    supersedes: entry.row.supersedes ?? null,
    supports,
    disposition,
    reason,
  });

  // Apply supersession only inside the same source lineage. A cross-lineage reference is rejected.
  const supersededBy = new Map<string, string>();
  for (const entry of relevant) {
    const reference = entry.row.supersedes;
    if (reference === undefined) continue;
    const sameLineage = relevant.filter(
      (target) =>
        target.id !== entry.id &&
        target.lineage === entry.lineage &&
        (target.id === reference || target.row.revision === reference || target.sourceId === reference),
    );
    if (sameLineage.length) {
      for (const target of sameLineage) supersededBy.set(target.id, entry.id);
      continue;
    }
    const otherLineage = relevant.some(
      (target) =>
        target.id !== entry.id &&
        target.lineage !== entry.lineage &&
        (target.id === reference || target.row.revision === reference || target.sourceId === reference),
    );
    if (otherLineage) {
      decisions.set(
        entry.id,
        makeDecision(entry, "rejected", `supersession of ${reference} crosses source lineage`, null),
      );
    }
  }

  const active: CompiledRow[] = [];
  for (const entry of relevant) {
    if (decisions.has(entry.id)) continue;
    const runtimeRanges = entry.requirements.filter(({ purl }) => purl === runtimeIdentity);
    const supports = runtimeRanges.every(({ range }) => matches(range, query.runtimeVersion));
    if (entry.row.withdrawn) {
      decisions.set(entry.id, makeDecision(entry, "withdrawn", "claim was withdrawn", supports));
      continue;
    }
    if (!matches(entry.subject, query.version)) {
      decisions.set(
        entry.id,
        makeDecision(entry, "out-of-range", "subject range does not cover the queried version", supports),
      );
      continue;
    }
    if (!effectiveAt(entry.row, asOf)) {
      decisions.set(
        entry.id,
        makeDecision(entry, "not-effective", "claim is not effective on the queried day", supports),
      );
      continue;
    }
    if (observedAt !== undefined && entry.observedAt > observedAt) {
      decisions.set(entry.id, makeDecision(entry, "unobserved", "claim was not observed by the queried day", supports));
      continue;
    }
    const superseding = supersededBy.get(entry.id);
    if (superseding !== undefined) {
      decisions.set(entry.id, makeDecision(entry, "superseded", `superseded by ${superseding}`, supports));
      continue;
    }
    if (evidence !== "all" && entry.kind !== evidence) {
      decisions.set(
        entry.id,
        makeDecision(entry, "filtered", `${entry.kind} evidence was filtered out by the ${evidence} query`, supports),
      );
      continue;
    }
    active.push(entry);
  }

  let candidates = active;
  if (evidence === "all") {
    const documented = active.filter((entry) => entry.kind === "documented");
    if (documented.length > 0) {
      candidates = documented;
      for (const entry of active.filter((item) => item.kind === "declared")) {
        const runtimeRanges = entry.requirements.filter(({ purl }) => purl === runtimeIdentity);
        const supports = runtimeRanges.every(({ range }) => matches(range, query.runtimeVersion));
        decisions.set(entry.id, makeDecision(entry, "rejected", "documented evidence takes precedence", supports));
      }
    }
  }

  const acceptsSupport = (entry: CompiledRow) =>
    entry.requirements
      .filter(({ purl }) => purl === runtimeIdentity)
      .every(({ range }) => matches(range, query.runtimeVersion));

  // Explicit documented queries compare stable runtime releases only.
  if (evidence === "documented" && !isStableRuntime(runtimeIdentity, query.runtimeVersion)) {
    for (const entry of candidates) {
      decisions.set(
        entry.id,
        makeDecision(entry, "filtered", "prerelease runtime versions have no stable documented support", null),
      );
    }
    const rejected = [...decisions.values()].filter((decision) => decision.disposition !== "accepted");
    const resolution: EvidenceResolution = {
      schemaVersion: "ebb.evidence-resolution.v1",
      query: {
        subject: subjectIdentity,
        version: query.version,
        runtime: runtimeIdentity,
        runtimeVersion: query.runtimeVersion,
        evidence,
        scope,
        asOf: asOf ?? null,
        observedAt: observedAt ?? null,
      },
      status: "unknown",
      reason: "prerelease runtime versions have no stable documented support",
      sourceIds: [],
      supporting: [],
      opposing: [],
      accepted: [],
      rejected: sortDecisions(rejected),
      unresolved: [],
    };
    return { resolution, rows: rowsById };
  }

  // Order by authority: documented over declared (already applied), then specificity of the subject range.
  const rankOf = (entry: CompiledRow) => specificity(entry);
  const topRank = candidates.reduce((best, entry) => Math.max(best, rankOf(entry)), 0);
  const primary = candidates.filter((entry) => rankOf(entry) === topRank);
  for (const entry of candidates.filter((item) => rankOf(item) < topRank)) {
    decisions.set(
      entry.id,
      makeDecision(entry, "rejected", "less specific evidence than the preferred primary claim", acceptsSupport(entry)),
    );
  }
  if (primary.length === 0) {
    const knownKinds = evidence === "all" ? "documented or declared" : evidence;
    const rejected = [...decisions.values()].filter((decision) => decision.disposition !== "accepted");
    const resolution: EvidenceResolution = {
      schemaVersion: "ebb.evidence-resolution.v1",
      query: {
        subject: subjectIdentity,
        version: query.version,
        runtime: runtimeIdentity,
        runtimeVersion: query.runtimeVersion,
        evidence,
        scope,
        asOf: asOf ?? null,
        observedAt: observedAt ?? null,
      },
      status: "unknown",
      reason:
        evidence === "documented"
          ? "no applicable documented evidence; installability metadata does not establish documented support"
          : `no applicable ${knownKinds} evidence`,
      sourceIds: [],
      supporting: [],
      opposing: [],
      accepted: [],
      rejected: sortDecisions(rejected),
      unresolved: [],
    };
    return { resolution, rows: rowsById };
  }

  const supporting = primary.filter(acceptsSupport);
  const opposing = primary.filter((entry) => !acceptsSupport(entry));
  if (supporting.length > 0 && opposing.length > 0) {
    const unresolved = primary.map((entry) => {
      const support = acceptsSupport(entry);
      const decision = makeDecision(
        entry,
        "unresolved",
        `equally authoritative ${entry.kind} evidence conflicts with ${primary
          .filter((other) => other.id !== entry.id)
          .map((other) => other.id)
          .join(", ")}`,
        support,
      );
      decisions.set(entry.id, decision);
      return decision;
    });
    const rejected = [...decisions.values()].filter(
      (decision) => decision.disposition !== "accepted" && decision.disposition !== "unresolved",
    );
    const resolution: EvidenceResolution = {
      schemaVersion: "ebb.evidence-resolution.v1",
      query: {
        subject: subjectIdentity,
        version: query.version,
        runtime: runtimeIdentity,
        runtimeVersion: query.runtimeVersion,
        evidence,
        scope,
        asOf: asOf ?? null,
        observedAt: observedAt ?? null,
      },
      status: "unresolved",
      reason: `equally authoritative ${primary[0]!.kind} evidence conflicts`,
      sourceIds: [],
      supporting: sortDecisions(supporting.map((entry) => decisions.get(entry.id)!)).map(
        (decision) => decision.sourceId,
      ),
      opposing: sortDecisions(opposing.map((entry) => decisions.get(entry.id)!)).map((decision) => decision.sourceId),
      accepted: [],
      rejected: sortDecisions(rejected),
      unresolved: sortDecisions(unresolved),
    };
    return { resolution, rows: rowsById };
  }

  const acceptedEntries = supporting.length > 0 ? supporting : opposing;
  const accepted = acceptedEntries.map((entry) => {
    const support = acceptsSupport(entry);
    const decision = makeDecision(
      entry,
      "accepted",
      support
        ? `${entry.kind} evidence supports the runtime on the queried version`
        : `${entry.kind} evidence excludes the runtime on the queried version`,
      support,
    );
    decisions.set(entry.id, decision);
    return decision;
  });
  const rejected = [...decisions.values()].filter((decision) => decision.disposition !== "accepted");
  const status = supporting.length > 0 ? "supported" : "not-supported";
  const sourceIds = [...new Set(accepted.map((decision) => decision.sourceId))].sort();
  const resolution: EvidenceResolution = {
    schemaVersion: "ebb.evidence-resolution.v1",
    query: {
      subject: subjectIdentity,
      version: query.version,
      runtime: runtimeIdentity,
      runtimeVersion: query.runtimeVersion,
      evidence,
      scope,
      asOf: asOf ?? null,
      observedAt: observedAt ?? null,
    },
    status,
    reason:
      status === "supported"
        ? `${accepted[0]!.kind} evidence supports the runtime`
        : `${accepted[0]!.kind} evidence excludes the runtime`,
    sourceIds,
    supporting: sortDecisions(accepted.filter((decision) => decision.supports === true)).map(
      (decision) => decision.sourceId,
    ),
    opposing: sortDecisions(accepted.filter((decision) => decision.supports === false)).map(
      (decision) => decision.sourceId,
    ),
    accepted: sortDecisions(accepted),
    rejected: sortDecisions(rejected),
    unresolved: [],
  };
  return { resolution, rows: rowsById };
}

function sortDecisions(decisions: readonly EvidenceClaimDecision[]): EvidenceClaimDecision[] {
  return [...decisions].sort((left, right) => {
    if (left.id !== right.id) return left.id < right.id ? -1 : 1;
    if (left.disposition !== right.disposition) return left.disposition < right.disposition ? -1 : 1;
    return left.sourceId < right.sourceId ? -1 : left.sourceId > right.sourceId ? 1 : 0;
  });
}

/** Resolve conflicting compatibility evidence deterministically, explaining each accepted and rejected source. */
export function resolveEvidence(
  tables: CompatibilityTable | readonly CompatibilityTable[],
  query: EvidenceQuery,
): EvidenceResolution {
  const list = Array.isArray(tables) ? (tables as readonly CompatibilityTable[]) : [tables as CompatibilityTable];
  return resolveCompiled(compileTables(list), query).resolution;
}

/** Replay archived observations in chronological order against the same query. */
export function replayEvidence(
  observations: readonly ArchivedObservation[],
  query: EvidenceQuery,
): EvidenceReplayResult {
  return {
    query,
    observations: [...observations]
      .sort((left, right) => (left.observedAt < right.observedAt ? -1 : left.observedAt > right.observedAt ? 1 : 0))
      .map((observation) => ({
        observedAt: observation.observedAt,
        resolution: resolveEvidence(observation.tables, {
          ...query,
          observedAt: query.observedAt ?? observation.observedAt,
          asOf: query.asOf ?? observation.asOf ?? observation.observedAt,
        }),
      })),
  };
}

const KUBERNETES_VERSION = /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/u;

function normalizeKubernetesVersion(raw: string): {
  version: string;
  minor: number;
  stable: boolean;
} {
  const match = KUBERNETES_VERSION.exec(raw.trim());
  if (!match) throw new EbbError("invalid-version", `Invalid Kubernetes version "${raw}".`);
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = match[3] === undefined ? 0 : Number(match[3]);
  const prerelease = match[4] === undefined ? "" : `-${match[4]}`;
  return { version: `${major}.${minor}.${patch}${prerelease}`, minor: major * 1000 + minor, stable: !prerelease };
}

function semverInterval(text: string): { lower: string; upper: string } | undefined {
  const match = /^vers:semver\/>=([^|]+)\|<([^|]+)$/u.exec(text);
  return match ? { lower: match[1]!, upper: match[2]! } : undefined;
}

function intersectSemverIntervals(texts: readonly string[]): string | null {
  if (!texts.length) return null;
  const compare = versionScheme("semver").compare;
  let lower: string | undefined;
  let upper: string | undefined;
  for (const text of texts) {
    const interval = semverInterval(text);
    if (!interval) return null;
    if (lower === undefined || compare(interval.lower, lower) > 0) lower = interval.lower;
    if (upper === undefined || compare(interval.upper, upper) < 0) upper = interval.upper;
  }
  if (lower === undefined || upper === undefined || compare(lower, upper) >= 0) return null;
  return `vers:semver/>=${lower}|<${upper}`;
}

/** Creates an offline compatibility reader. Table order breaks ties at the same evidence level. */
export function createCompatibilityReader(tables: readonly CompatibilityTable[]): CompatibilityReader {
  const compiled = compileTables(tables);
  const bySubject = new Map<string, CompiledRow[]>();
  for (const entry of compiled) {
    const entries = bySubject.get(entry.row.subject) ?? [];
    entries.push(entry);
    bySubject.set(entry.row.subject, entries);
  }

  function requirementsOf(purl: string, version: string): readonly CompatibilityRow[] {
    return (bySubject.get(purlIdentity(purl)) ?? [])
      .filter(({ subject }) => matches(subject, version))
      .map(({ row }) => row);
  }

  function legacySupports(purl: string, version: string, runtimePurl: string, runtimeVersion: string): SupportResult {
    const runtime = purlIdentity(runtimePurl);
    const candidates = (bySubject.get(purlIdentity(purl)) ?? []).filter(
      ({ row, requirements }) =>
        canUse(row, runtime, runtimeVersion) && requirements.some(({ purl }) => purl === runtime),
    );
    const documented = candidates.filter(({ row, subject }) => row.kind === "documented" && matches(subject, version));
    const authoritative = documented.length
      ? documented
      : candidates.filter(({ row, subject }) => row.kind === "declared" && matches(subject, version));
    const matching = authoritative.find(({ requirements }) =>
      requirements.filter(({ purl }) => purl === runtime).every(({ range }) => matches(range, runtimeVersion)),
    );
    if (matching) return { status: "supported", row: matching.row };
    const fallback = authoritative[0];
    return fallback ? { status: "not-supported", row: fallback.row } : { status: "unknown" };
  }

  function legacyFirstSupporting(purl: string, runtimePurl: string, runtimeVersion: string): FirstSupportingResult {
    const runtime = purlIdentity(runtimePurl);
    const entries = (bySubject.get(purlIdentity(purl)) ?? []).filter(({ row, requirements }) => {
      const ranges = requirements.filter(({ purl }) => purl === runtime);
      return (
        canUse(row, runtime, runtimeVersion) &&
        ranges.length > 0 &&
        ranges.every(({ range }) => matches(range, runtimeVersion))
      );
    });
    const scheme = entries[0]?.subject.scheme;
    if (!scheme) return { status: "unknown" };
    const compare = versionScheme(scheme);
    const candidates = new Set(
      entries.flatMap(({ subject }) =>
        subject.constraints
          .filter(({ comparator }) => comparator === "=" || comparator === ">=")
          .map(({ version }) => version),
      ),
    );
    for (const version of [...candidates].sort((left, right) => compare.compare(left, right))) {
      const answer = legacySupports(purl, version, runtime, runtimeVersion);
      if (answer.status === "supported") return { status: answer.status, row: answer.row, version };
    }
    return { status: "unknown" };
  }

  function resolve(query: EvidenceQuery): EvidenceResolution {
    return resolveCompiled(compiled, query).resolution;
  }

  function javascriptSupports(query: JavascriptCompatibilityQuery): JavascriptCompatibilityResult {
    const subject = purlIdentity(query.subject);
    const runtimes = query.runtimes.map(({ purl, version }) => ({ purl: purlIdentity(purl), version }));
    const evidence = query.evidence ?? query.kind ?? "all";
    const scope = query.scope ?? "runtime";
    const asOf = query.asOf ?? null;
    const observedAt = query.observedAt ?? null;
    const normalizedQuery = { subject, version: query.version, runtimes, evidence, scope, asOf, observedAt };
    const entries = (bySubject.get(subject) ?? []).filter(
      ({ row, subject: subjectRange, scope: rowScope, observedAt: rowObserved }) =>
        matches(subjectRange, query.version) &&
        row.withdrawn !== true &&
        (scope === "*" || rowScope === scope) &&
        (evidence === "all" || row.kind === evidence) &&
        (row.kind !== "documented" || isStableRuntime(subject, query.version)) &&
        effectiveAt(row, asOf ?? undefined) &&
        (observedAt === null || rowObserved <= observedAt),
    );
    const candidates: JavascriptCompatibilityCandidate[] = entries
      .map((entry) => {
        const constraints = runtimes.map((runtime): JavascriptCompatibilityConstraint => {
          const ranges = entry.requirements.filter(({ purl }) => purl === runtime.purl);
          if (!ranges.length) return { ...runtime, vers: "vers:generic/*", status: "missing" };
          const stable = entry.kind !== "documented" || isStableRuntime(runtime.purl, runtime.version);
          const status =
            stable &&
            canUse(entry.row, runtime.purl, runtime.version) &&
            ranges.every(({ range }) => matches(range, runtime.version))
              ? "matched"
              : "mismatched";
          return { ...runtime, vers: ranges.map(({ text }) => text).join("|"), status };
        });
        const status = constraints.every(({ status }) => status === "matched")
          ? "supported"
          : constraints.some(({ status }) => status === "missing")
            ? "unknown"
            : "not-supported";
        return {
          rowId: entry.id,
          subject: entry.row.subject,
          subjectVers: entry.row.subjectVers,
          kind: entry.kind,
          source: entry.row.source,
          status,
          constraints,
        } as const;
      })
      .sort((left, right) => (left.rowId < right.rowId ? -1 : left.rowId > right.rowId ? 1 : 0));
    const complete = candidates.filter(({ constraints }) => constraints.every(({ status }) => status !== "missing"));
    const documented = complete.filter(({ kind }) => kind === "documented");
    const authoritative =
      evidence === "all" && documented.length ? documented : complete.length ? complete : candidates;
    const specificityOf = (rowId: string) => {
      const entry = entries.find(({ id }) => id === rowId);
      return entry ? specificity(entry) : 0;
    };
    const supported = authoritative.filter(({ status }) => status === "supported");
    const rejectedRowIds = authoritative.filter(({ status }) => status !== "supported").map(({ rowId }) => rowId);
    if (supported.length) {
      const top = Math.max(...supported.map(({ rowId }) => specificityOf(rowId)));
      const accepted = supported.filter(({ rowId }) => specificityOf(rowId) === top);
      const opposing = authoritative.filter(
        ({ status, rowId }) => status !== "supported" && specificityOf(rowId) === top,
      );
      if (
        opposing.length &&
        accepted.length !== authoritative.filter(({ rowId }) => specificityOf(rowId) === top).length
      ) {
        return {
          schemaVersion: "ebb.javascript-compatibility.v1",
          query: normalizedQuery,
          status: "unresolved",
          reason: "equally specific framework rows disagree",
          acceptedRowIds: accepted.map(({ rowId }) => rowId),
          rejectedRowIds,
          candidates,
        };
      }
      return {
        schemaVersion: "ebb.javascript-compatibility.v1",
        query: normalizedQuery,
        status: "supported",
        reason: "one framework row satisfies every queried runtime constraint",
        acceptedRowIds: accepted.map(({ rowId }) => rowId),
        rejectedRowIds: authoritative
          .filter(
            ({ rowId, status }) =>
              status !== "supported" || specificityOf(rowId) !== top || !accepted.some((row) => row.rowId === rowId),
          )
          .map(({ rowId }) => rowId),
        candidates,
      };
    }
    if (authoritative.length) {
      return {
        schemaVersion: "ebb.javascript-compatibility.v1",
        query: normalizedQuery,
        status: "not-supported",
        reason:
          "no complete framework row satisfies all constraints; constraints from different rows cannot be combined",
        acceptedRowIds: [],
        rejectedRowIds: authoritative.map(({ rowId }) => rowId),
        candidates,
      };
    }
    return {
      schemaVersion: "ebb.javascript-compatibility.v1",
      query: normalizedQuery,
      status: "unknown",
      reason: candidates.length
        ? "no authoritative row applies"
        : "no framework row matches the queried subject version",
      acceptedRowIds: [],
      rejectedRowIds: [],
      candidates,
    };
  }

  function kubernetesSupports(query: KubernetesCompatibilityQuery): KubernetesCompatibilityResult {
    const normalizeComponent = (entry: KubernetesCompatibilityComponent) => ({
      purl: purlIdentity(entry.purl),
      version: normalizeKubernetesVersion(entry.version),
    });
    const seenServers = new Set<string>();
    const normalizedServers = query.apiServers
      .map((entry) =>
        typeof entry === "string" ? normalizeKubernetesVersion(entry) : normalizeKubernetesVersion(entry.version),
      )
      .filter((server) => {
        if (seenServers.has(server.version)) return false;
        seenServers.add(server.version);
        return true;
      });
    const components = query.components.map(normalizeComponent);
    const evidence = query.evidence ?? query.kind ?? "all";
    const scope = query.scope ?? "runtime";
    const asOf = query.asOf ?? null;
    const observedAt = query.observedAt ?? null;
    const normalizedQuery = {
      apiServers: normalizedServers.map(({ version }) => version),
      components: components.map(({ purl, version }) => ({ purl, version: version.version })),
      evidence,
      scope,
      asOf,
      observedAt,
    };
    const compare = versionScheme("semver").compare;
    const sortedServers = [...normalizedServers].sort((left, right) => compare(left.version, right.version));
    const newest = sortedServers.at(-1)?.version ?? "";
    const oldest = sortedServers[0]?.version ?? "";
    const span = sortedServers.length ? sortedServers.at(-1)!.minor - sortedServers[0]!.minor : 0;
    if (!normalizedServers.length) {
      return {
        schemaVersion: "ebb.kubernetes-compatibility.v1",
        query: normalizedQuery,
        status: "unknown",
        reason: "no kube-apiserver version was supplied",
        acceptedRowIds: [],
        rejectedRowIds: [],
        apiServerSkew: { newest, oldest, span, status: "unknown" },
        intersections: [],
        candidates: [],
      };
    }
    if (normalizedServers.some((server) => !server.stable) || components.some(({ version }) => !version.stable)) {
      return {
        schemaVersion: "ebb.kubernetes-compatibility.v1",
        query: normalizedQuery,
        status: "unknown",
        reason: "prerelease versions have no stable documented version skew policy",
        acceptedRowIds: [],
        rejectedRowIds: [],
        apiServerSkew: { newest, oldest, span, status: "unknown" },
        intersections: [],
        candidates: [],
      };
    }
    const activeRows = sortedCompiled(
      compiled.filter(
        (entry) =>
          entry.row.withdrawn !== true &&
          (scope === "*" || entry.scope === scope) &&
          (evidence === "all" || entry.kind === evidence) &&
          effectiveAt(entry.row, asOf ?? undefined) &&
          (observedAt === null || entry.observedAt <= observedAt),
      ),
    );
    const rowsFor = (purl: string, version: string) =>
      activeRows.filter(({ row, subject }) => purlIdentity(row.subject) === purl && matches(subject, version));
    const apiServerPurl = "pkg:generic/kube-apiserver";
    const apiRowsByServer = normalizedServers.map((server) => ({
      apiServer: server.version,
      rows: rowsFor(apiServerPurl, server.version),
    }));
    const missingServer = apiRowsByServer.find(({ rows }) => rows.length === 0);
    if (missingServer) {
      return {
        schemaVersion: "ebb.kubernetes-compatibility.v1",
        query: normalizedQuery,
        status: "unknown",
        reason:
          evidence === "all"
            ? `no version skew policy row covers kube-apiserver ${missingServer.apiServer}`
            : `no applicable ${evidence} version skew policy row covers kube-apiserver ${missingServer.apiServer}`,
        acceptedRowIds: [],
        rejectedRowIds: [],
        apiServerSkew: { newest, oldest, span, status: span <= 1 ? "matched" : "mismatched" },
        intersections: [],
        candidates: [],
      };
    }
    const constrain = (
      entry: CompiledRow,
      component: { purl: string; version: { version: string } },
    ): KubernetesCompatibilityConstraint => {
      const ranges = entry.requirements.filter(({ purl }) => purl === component.purl);
      if (!ranges.length)
        return {
          purl: component.purl,
          version: component.version.version,
          vers: "vers:generic/*",
          status: "missing",
        };
      const stable = entry.kind !== "documented" || isStableRuntime(component.purl, component.version.version);
      const accepted =
        stable &&
        canUse(entry.row, component.purl, component.version.version) &&
        ranges.every(({ range }) => matches(range, component.version.version));
      return {
        purl: component.purl,
        version: component.version.version,
        vers: ranges.map(({ text }) => text).join("|"),
        status: accepted ? "matched" : "mismatched",
      };
    };
    const candidateFrom = (
      entry: CompiledRow,
      constraints: readonly KubernetesCompatibilityConstraint[],
    ): KubernetesCompatibilityCandidate => ({
      rowId: entry.id,
      subject: entry.row.subject,
      subjectVers: entry.row.subjectVers,
      kind: entry.kind,
      source: entry.row.source,
      status: constraints.every(({ status }) => status === "matched")
        ? "supported"
        : constraints.some(({ status }) => status === "missing")
          ? "unknown"
          : "not-supported",
      constraints,
    });
    const apiCandidates: KubernetesCompatibilityCandidate[] = [];
    const conflictServers = new Set<string>();
    for (const { apiServer, rows } of apiRowsByServer) {
      const statuses = new Set<string>();
      for (const entry of rows) {
        const candidate = candidateFrom(
          entry,
          components.map((component) => constrain(entry, component)),
        );
        apiCandidates.push(candidate);
        statuses.add(candidate.status);
      }
      if (statuses.has("supported") && statuses.has("not-supported")) conflictServers.add(apiServer);
    }
    const intersections: KubernetesCompatibilityIntersection[] = components.map((component) => {
      const perServer = apiRowsByServer.map(({ apiServer, rows }) => {
        const constraint = constrain(rows[0]!, component);
        return { apiServer, vers: constraint.vers, status: constraint.status };
      });
      const status = perServer.some((entry) => entry.status === "missing")
        ? "missing"
        : perServer.some((entry) => entry.status === "mismatched")
          ? "mismatched"
          : "matched";
      const ranges = perServer.map(({ vers }) => vers).filter((vers) => vers !== "vers:generic/*");
      return {
        purl: component.purl,
        version: component.version.version,
        vers: status === "missing" ? null : intersectSemverIntervals(ranges),
        status,
        apiServers: perServer,
      };
    });
    const relationCandidates: KubernetesCompatibilityCandidate[] = [];
    for (const component of components) {
      if (component.purl === apiServerPurl) continue;
      for (const entry of rowsFor(component.purl, component.version.version)) {
        const constraints = components
          .filter(
            (other) =>
              !(other.purl === component.purl && other.version.version === component.version.version) &&
              entry.requirements.some(({ purl }) => purl === other.purl),
          )
          .map((other) => constrain(entry, other));
        if (constraints.length) relationCandidates.push(candidateFrom(entry, constraints));
      }
    }
    const allApiRows = apiRowsByServer.flatMap(({ rows }) => rows);
    const selfRanges = allApiRows.flatMap((entry) => entry.requirements.filter(({ purl }) => purl === apiServerPurl));
    let skewStatus: "matched" | "mismatched" = "matched";
    for (const server of normalizedServers) {
      if (!selfRanges.length) {
        if (span > 1) skewStatus = "mismatched";
        continue;
      }
      for (const { range } of selfRanges) if (!matches(range, server.version)) skewStatus = "mismatched";
    }
    const apiServerSkew = { newest, oldest, span, status: skewStatus };
    const candidates = [...apiCandidates, ...relationCandidates].sort((left, right) =>
      left.rowId < right.rowId ? -1 : left.rowId > right.rowId ? 1 : 0,
    );
    const anyNotSupported =
      candidates.some(({ status }) => status === "not-supported") ||
      intersections.some(({ status }) => status === "mismatched") ||
      skewStatus === "mismatched";
    const anyUnknown =
      candidates.some(({ status }) => status === "unknown") || intersections.some(({ status }) => status === "missing");
    const uniqueIds = (values: readonly string[]) => [...new Set(values)].sort();
    let status: KubernetesCompatibilityResult["status"];
    let reason: string;
    if (conflictServers.size) {
      status = "unresolved";
      reason = "equally authoritative version skew policy rows disagree";
    } else if (anyNotSupported) {
      status = "not-supported";
      reason =
        skewStatus === "mismatched"
          ? "newest and oldest kube-apiserver instances differ by more than one minor version"
          : "at least one component violates the directional version skew policy";
    } else if (anyUnknown) {
      status = "unknown";
      reason = intersections.some(({ status: entryStatus }) => entryStatus === "missing")
        ? "no applicable version skew policy covers every supplied component"
        : "no authoritative version skew policy applies";
    } else {
      status = "supported";
      reason = "every supplied component satisfies the directional version skew policy for all supplied API servers";
    }
    const acceptedRowIds = status === "supported" ? uniqueIds(candidates.map(({ rowId }) => rowId)) : [];
    const rejectedRowIds =
      status === "not-supported"
        ? uniqueIds(
            candidates
              .filter(({ status: candidateStatus }) => candidateStatus !== "supported")
              .map(({ rowId }) => rowId),
          )
        : [];
    return {
      schemaVersion: "ebb.kubernetes-compatibility.v1",
      query: normalizedQuery,
      status,
      reason,
      acceptedRowIds,
      rejectedRowIds:
        status === "not-supported" && rejectedRowIds.length === 0 && candidates.length
          ? uniqueIds(candidates.map(({ rowId }) => rowId))
          : rejectedRowIds,
      apiServerSkew,
      intersections,
      candidates,
    };
  }

  function databaseDriverSupports(query: DatabaseDriverCompatibilityQuery): DatabaseDriverCompatibilityResult {
    const subject = purlIdentity(query.subject);
    const baseAxes = query.runtimes ?? [
      ...(query.runtime ? [query.runtime] : []),
      ...(query.server ? [query.server] : []),
    ];
    const axes = [...baseAxes, ...(query.extraAxes ?? [])];
    if (axes.length === 0) throw new EbbError("invalid-version", "At least one runtime axis is required.");
    const runtimes = axes.map(({ purl, version }) => ({ purl: purlIdentity(purl), version }));
    const evidence = query.evidence ?? query.kind ?? "all";
    const scope = query.scope ?? "runtime";
    const asOf = query.asOf ?? null;
    const observedAt = query.observedAt ?? null;
    if (asOf !== null && !isCalendarDate(asOf)) throw new EbbError("invalid-date", `Invalid asOf date "${asOf}".`);
    if (observedAt !== null && !isCalendarDate(observedAt))
      throw new EbbError("invalid-date", `Invalid observedAt date "${observedAt}".`);
    const normalizedQuery = { subject, version: query.version, runtimes, evidence, scope, asOf, observedAt };
    const entries = (bySubject.get(subject) ?? []).filter(
      ({ row, subject: subjectRange, scope: rowScope, observedAt: rowObserved }) =>
        matches(subjectRange, query.version) &&
        row.withdrawn !== true &&
        (scope === "*" || rowScope === scope) &&
        (evidence === "all" || row.kind === evidence) &&
        (row.kind !== "documented" || isStableRuntime(subject, query.version)) &&
        effectiveAt(row, asOf ?? undefined) &&
        (observedAt === null || rowObserved <= observedAt),
    );
    const candidates: DatabaseDriverCompatibilityCandidate[] = entries
      .map((entry) => {
        const constraints = runtimes.map((runtime): DatabaseDriverCompatibilityConstraint => {
          const ranges = entry.requirements.filter(({ purl }) => purl === runtime.purl);
          if (!ranges.length) return { ...runtime, vers: "vers:generic/*", status: "missing" };
          const vers = ranges.map(({ text }) => text).join("|");
          if (entry.kind === "documented" && !isStableRuntime(runtime.purl, runtime.version))
            return { ...runtime, vers, status: "missing" };
          const status =
            canUse(entry.row, runtime.purl, runtime.version) &&
            ranges.every(({ range }) => matches(range, runtime.version))
              ? "matched"
              : "mismatched";
          return { ...runtime, vers, status };
        });
        const status = constraints.every(({ status: value }) => value === "matched")
          ? "supported"
          : constraints.some(({ status: value }) => value === "mismatched")
            ? "not-supported"
            : "unknown";
        return {
          rowId: entry.id,
          subject: entry.row.subject,
          subjectVers: entry.row.subjectVers,
          kind: entry.kind,
          source: entry.row.source,
          status,
          constraints,
        } as const;
      })
      .sort((left, right) => (left.rowId < right.rowId ? -1 : left.rowId > right.rowId ? 1 : 0));
    const complete = candidates.filter(({ constraints }) => constraints.every(({ status }) => status !== "missing"));
    const documented = complete.filter(({ kind }) => kind === "documented");
    const authoritative = evidence === "all" && documented.length ? documented : complete;
    const specificityOf = (rowId: string) => {
      const entry = entries.find(({ id }) => id === rowId);
      return entry ? specificity(entry) : 0;
    };
    const supported = authoritative.filter(({ status }) => status === "supported");
    if (supported.length) {
      const top = Math.max(...supported.map(({ rowId }) => specificityOf(rowId)));
      const accepted = supported.filter(({ rowId }) => specificityOf(rowId) === top);
      const sameTop = authoritative.filter(({ rowId }) => specificityOf(rowId) === top);
      if (accepted.length !== sameTop.length) {
        return {
          schemaVersion: "ebb.database-driver-compatibility.v1",
          query: normalizedQuery,
          status: "unresolved",
          reason: "equally specific driver compatibility rows disagree",
          acceptedRowIds: accepted.map(({ rowId }) => rowId),
          rejectedRowIds: authoritative
            .filter(({ rowId }) => !accepted.some((row) => row.rowId === rowId))
            .map(({ rowId }) => rowId),
          candidates,
        };
      }
      return {
        schemaVersion: "ebb.database-driver-compatibility.v1",
        query: normalizedQuery,
        status: "supported",
        reason: "one driver row satisfies every queried runtime and server constraint",
        acceptedRowIds: accepted.map(({ rowId }) => rowId),
        rejectedRowIds: authoritative
          .filter(({ rowId }) => !accepted.some((row) => row.rowId === rowId))
          .map(({ rowId }) => rowId),
        candidates,
      };
    }
    if (authoritative.length) {
      return {
        schemaVersion: "ebb.database-driver-compatibility.v1",
        query: normalizedQuery,
        status: "not-supported",
        reason:
          "no complete driver compatibility row satisfies all constraints; constraints from different rows cannot be combined",
        acceptedRowIds: [],
        rejectedRowIds: authoritative.map(({ rowId }) => rowId),
        candidates,
      };
    }
    const blocked = candidates.filter(({ status }) => status === "not-supported");
    if (blocked.length) {
      return {
        schemaVersion: "ebb.database-driver-compatibility.v1",
        query: normalizedQuery,
        status: "not-supported",
        reason: "a documented driver constraint mismatch blocks the queried tuple",
        acceptedRowIds: [],
        rejectedRowIds: blocked.map(({ rowId }) => rowId),
        candidates,
      };
    }
    return {
      schemaVersion: "ebb.database-driver-compatibility.v1",
      query: normalizedQuery,
      status: "unknown",
      reason: candidates.length
        ? "applicable driver rows do not document every queried axis"
        : evidence === "all"
          ? "no driver compatibility row matches the queried subject version"
          : `no applicable ${evidence} driver compatibility evidence`,
      acceptedRowIds: [],
      rejectedRowIds: [],
      candidates,
    };
  }

  function isDatabaseDriverQuery(
    query: JavascriptCompatibilityQuery | DatabaseDriverCompatibilityQuery | WidenedCompatibilityQuery,
  ): boolean {
    if ("runtime" in query || "server" in query || "extraAxes" in query) return true;
    const identity = purlIdentity(query.subject);
    if (identity.startsWith("pkg:maven/")) return true;
    return (bySubject.get(identity) ?? []).some(({ id }) => id.startsWith("database-driver-compatibility."));
  }

  function supports(query: DatabaseDriverCompatibilityQuery): DatabaseDriverCompatibilityResult;
  function supports(query: JavascriptCompatibilityQuery): JavascriptCompatibilityResult;
  function supports(
    query: WidenedCompatibilityQuery,
  ): JavascriptCompatibilityResult | DatabaseDriverCompatibilityResult;
  function supports(query: KubernetesCompatibilityQuery): KubernetesCompatibilityResult;
  function supports(query: GpuCompatibilityQuery): GpuCompatibilityResult;
  function supports(
    purl: string,
    version: string,
    runtimePurl: string,
    runtimeVersion: string,
    options?: EvidenceQueryOptions,
  ): SupportResult;
  function supports(
    purlOrQuery:
      | string
      | JavascriptCompatibilityQuery
      | DatabaseDriverCompatibilityQuery
      | WidenedCompatibilityQuery
      | KubernetesCompatibilityQuery
      | GpuCompatibilityQuery,
    version?: string,
    runtimePurl?: string,
    runtimeVersion?: string,
    options?: EvidenceQueryOptions,
  ): SupportResult | JointCompatibilityResult {
    if (typeof purlOrQuery !== "string") {
      if (isGpuQuery(purlOrQuery))
        return gpuSupports(
          compiled.map(({ row }) => row),
          purlOrQuery,
        );
      if ("apiServers" in purlOrQuery) return kubernetesSupports(purlOrQuery as KubernetesCompatibilityQuery);
      return isDatabaseDriverQuery(purlOrQuery)
        ? databaseDriverSupports(purlOrQuery as DatabaseDriverCompatibilityQuery)
        : javascriptSupports(purlOrQuery as JavascriptCompatibilityQuery);
    }
    const purl = purlOrQuery;
    if (options === undefined) return legacySupports(purl, version!, runtimePurl!, runtimeVersion!);
    const internal = resolveCompiled(compiled, {
      ...options,
      subject: purl,
      version: version!,
      runtime: runtimePurl!,
      runtimeVersion: runtimeVersion!,
    });
    const { resolution } = internal;
    if (resolution.status === "supported" || resolution.status === "not-supported") {
      const row = internal.rows.get(resolution.accepted[0]!.id);
      if (row) return { status: resolution.status, row, resolution };
    }
    return { status: "unknown", resolution };
  }

  function firstSupporting(
    purl: string,
    runtimePurl: string,
    runtimeVersion: string,
    options?: EvidenceQueryOptions,
  ): FirstSupportingResult {
    if (options === undefined) return legacyFirstSupporting(purl, runtimePurl, runtimeVersion);
    const runtime = purlIdentity(runtimePurl);
    const evidence = options.evidence ?? options.kind ?? "all";
    const scope = options.scope ?? "runtime";
    const entries = (bySubject.get(purlIdentity(purl)) ?? []).filter(({ row, requirements, scope: rowScope }) => {
      if (scope !== "*" && rowScope !== scope) return false;
      if (evidence !== "all" && row.kind !== evidence) return false;
      if (evidence === "documented" && !isStableRuntime(runtime, runtimeVersion)) return false;
      const ranges = requirements.filter(({ purl: requirementPurl }) => requirementPurl === runtime);
      return (
        canUse(row, runtime, runtimeVersion) &&
        ranges.length > 0 &&
        ranges.every(({ range }) => matches(range, runtimeVersion))
      );
    });
    const scheme = entries[0]?.subject.scheme;
    if (!scheme) return { status: "unknown" };
    const compare = versionScheme(scheme);
    const candidates = new Set(
      entries.flatMap(({ subject }) =>
        subject.constraints
          .filter(({ comparator }) => comparator === "=" || comparator === ">=")
          .map(({ version }) => version),
      ),
    );
    for (const version of [...candidates].sort((left, right) => compare.compare(left, right))) {
      const answer = supports(purl, version, runtime, runtimeVersion, options);
      if (answer.status === "supported")
        return {
          status: answer.status,
          row: answer.row,
          version,
          ...(answer.resolution !== undefined ? { resolution: answer.resolution } : {}),
        };
    }
    return { status: "unknown" };
  }

  return { requirementsOf, supports, firstSupporting, resolve };
}

let bundledReader: CompatibilityReader | undefined;
let bundledTableList: readonly CompatibilityTable[] | undefined;

/**
 * Returns the compatibility tables shipped with this package, sorted by file name.
 * Tables are read from disk once, offline, and shared between callers: treat them as read-only.
 */
export function bundledCompatibilityTables(): readonly CompatibilityTable[] {
  if (!bundledTableList) {
    const directory = new URL("../../registry/tables/", import.meta.url);
    bundledTableList = readdirSync(directory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".compat.json"))
      .map((entry) => entry.name)
      .sort()
      .map((name) => JSON.parse(readFileSync(new URL(name, directory), "utf8")) as CompatibilityTable);
  }
  return bundledTableList;
}

function bundled(): CompatibilityReader {
  bundledReader ??= createCompatibilityReader(bundledCompatibilityTables());
  return bundledReader;
}

/** Lists matching rows, with both documented and declared evidence. */
export function requirementsOf(purl: string, version: string): readonly CompatibilityRow[] {
  return bundled().requirementsOf(purl, version);
}

/** Evaluates joint database driver, server and runtime constraints as complete driver rows. */
export function supports(query: DatabaseDriverCompatibilityQuery): DatabaseDriverCompatibilityResult;
/** Evaluates one runtime or a joint set of runtimes against complete compatibility rows. */
export function supports(query: JavascriptCompatibilityQuery): JavascriptCompatibilityResult;
/** Evaluates a widened subject whose profile is resolved at runtime. */
export function supports(
  query: WidenedCompatibilityQuery,
): JavascriptCompatibilityResult | DatabaseDriverCompatibilityResult;
/** Evaluates explicit Kubernetes component versions against directional skew policies. */
export function supports(query: KubernetesCompatibilityQuery): KubernetesCompatibilityResult;
/** Evaluates a framework release or build against an OS, NVIDIA driver and CUDA toolkit. */
export function supports(query: GpuCompatibilityQuery): GpuCompatibilityResult;
export function supports(
  purl: string,
  version: string,
  runtimePurl: string,
  runtimeVersion: string,
  options?: EvidenceQueryOptions,
): SupportResult;
export function supports(
  purlOrQuery:
    | string
    | JavascriptCompatibilityQuery
    | DatabaseDriverCompatibilityQuery
    | WidenedCompatibilityQuery
    | KubernetesCompatibilityQuery
    | GpuCompatibilityQuery,
  version?: string,
  runtimePurl?: string,
  runtimeVersion?: string,
  options?: EvidenceQueryOptions,
): SupportResult | JointCompatibilityResult {
  if (typeof purlOrQuery !== "string") return bundled().supports(purlOrQuery as never);
  return bundled().supports(purlOrQuery, version!, runtimePurl!, runtimeVersion!, options);
}

/** Finds the first explicitly supported release evidenced by the bundled tables. */
export function firstSupporting(
  purl: string,
  runtimePurl: string,
  runtimeVersion: string,
  options?: EvidenceQueryOptions,
): FirstSupportingResult {
  return bundled().firstSupporting(purl, runtimePurl, runtimeVersion, options);
}

/** Explicit documented-support query; declared installation metadata cannot answer it. */
export function documentedSupport(
  purl: string,
  version: string,
  runtimePurl: string,
  runtimeVersion: string,
  options?: Omit<EvidenceQueryOptions, "evidence" | "kind">,
): SupportResult {
  return bundled().supports(purl, version, runtimePurl, runtimeVersion, { ...options, evidence: "documented" });
}

/** Explain a compatibility decision using the bundled tables. */
export function resolveBundledEvidence(query: EvidenceQuery): EvidenceResolution {
  return bundled().resolve(query);
}
