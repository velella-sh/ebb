/**
 * The lifecycle data types: severities, evidence sources, usage matchers, migration guidance and data info.
 * Consumers can re-export these from their own modules.
 */

/** How much attention a finding or rule deserves, from informational to critical. */
export type Severity = "info" | "low" | "medium" | "high" | "critical";

export const severityValues: readonly Severity[] = ["info", "low", "medium", "high", "critical"] as const;

/** An authoritative page a lifecycle claim was read from, with the day it was reviewed. */
export interface EvidenceSource {
  /** Human-readable title of the evidence document. */
  title: string;
  /** HTTPS URL of the original evidence. */
  url: string;
  /** UTC calendar day the source was accessed, when recorded. */
  accessedAt?: string;
  /** HTTPS URL of a preserved archive snapshot. */
  archiveUrl?: string;
  /** UTC calendar day the archive snapshot was captured, when recorded. */
  archivedAt?: string;
  /** JSON Pointer locating the evidence within a structured document. */
  pointer?: string;
}

export const sourceLanguageValues = [
  "javascript",
  "typescript",
  "python",
  "go",
  "rust",
  "csharp",
  "java",
  "kotlin",
  "ruby",
  "json",
  "yaml",
  "toml",
  "ini",
  "php",
  "swift",
  "dart",
] as const;

/** A language or data format the source-usage scanner can read. */
export type SourceLanguage = (typeof sourceLanguageValues)[number];

export interface ImportUsageMatcher {
  kind: "import";
  language:
    | "javascript"
    | "typescript"
    | "python"
    | "go"
    | "java"
    | "kotlin"
    | "rust"
    | "csharp"
    | "ruby"
    | "php"
    | "swift"
    | "dart";
  module: string;
}

export interface CallUsageMatcher {
  kind: "call";
  language:
    | "javascript"
    | "typescript"
    | "python"
    | "go"
    | "java"
    | "kotlin"
    | "rust"
    | "csharp"
    | "ruby"
    | "php"
    | "swift"
    | "dart";
  module: string;
  targets: string[];
}

export interface ConfigUsageMatcher {
  kind: "config-key";
  language: SourceLanguage;
  key: string;
  valueIncludes?: string;
}

export const symbolShapeValues = ["call", "construct", "reference", "method", "option"] as const;
export type SymbolShape = (typeof symbolShapeValues)[number];

/**
 * A deprecated function, method, class, or option inside a module. Evaluated by parser-backed usage
 * analysis only; the regex scanner ignores it.
 */
export interface SymbolUsageMatcher {
  kind: "symbol";
  language: "javascript" | "typescript" | "python";
  /** Module that exports the symbol. Omit for globals and builtins such as `Buffer` or `open`. */
  module?: string;
  /** Dotted path from the module, for example `parse`, `Buffer.alloc`, or `datetime.utcnow`. */
  symbol: string;
  /**
   * How the symbol is used: called, constructed with `new`, referenced, called as a method of any receiver
   * inside a `unittest.TestCase` subclass (Python only), or passed an option.
   */
  shape: SymbolShape;
  /** For `option`: the property name the deprecated option uses in the call's options object. */
  option?: string;
  /** For `option`: zero-based position of the options argument. Defaults to the last argument. */
  argument?: number;
  /** What to use instead of this symbol; overrides the rule's `replacement` in reports. */
  replacement?: string;
}

/** One way a deprecated API can appear in source, selected by import, call, config key, or symbol. */
export type UsageMatcher = ImportUsageMatcher | CallUsageMatcher | ConfigUsageMatcher | SymbolUsageMatcher;

/** One ordered action in a migration, and whether it changes the declaration, its usages, or both. */
export interface MigrationGuidanceStep {
  id: string;
  title: string;
  instructions: string;
  targets: "declaration" | "usages" | "all";
}

/** A command a person can run to confirm a migration, with the reason for running it. */
export interface VerificationCommand {
  command: string;
  purpose: string;
}

/** Reviewed constraints, steps, and verification commands for replacing a deprecated API. */
export interface MigrationGuidance {
  constraints: string[];
  steps: MigrationGuidanceStep[];
  verification: VerificationCommand[];
}

/** The lowest runtime versions a rule's replacement works on. */
export interface ReplacementRequirements {
  node?: string;
  python?: string;
}

/** The relationship between a deprecated component and its suggested replacement. */
export type ReplacementKind = "successor" | "alternative" | "upgrade";

/** A structured replacement target: package URL, optional version/constraint, name, kind, and optional note. */
export interface ReplacementItem {
  /** Package URL of the suggested replacement. */
  purl: string;
  /** VERS range limiting the versions of the suggested replacement, when supplied. */
  vers?: string;
  /** Human-readable display name of the replacement. */
  name: string;
  /** Relationship between the original component and its replacement. */
  kind: ReplacementKind;
  /** Additional migration guidance, when supplied. */
  note?: string;
}

/** One published POM that moves a package version to new coordinates. */
export interface RelocationHop {
  /** Versioned package URL the POM was published for. */
  from: string;
  /** Versioned package URL the POM names. */
  to: string;
  /** The cited POM. */
  pom: string;
}

/** Followed relocation hops and why the traversal stopped. */
export interface RelocationPath {
  /** The published hops, from the queried version onwards. */
  hops: RelocationHop[];
  /** Why no further hop was followed. */
  stop: "resolved" | "cycle" | "missing-pom" | "depth-limit";
}

/** A replacement reached through Maven relocations, with the path that leads to it. */
export interface RelocatedReplacement extends ReplacementItem {
  /** Set only when a relocation was followed. */
  relocation?: RelocationPath;
}

/** Which lifecycle data a result was produced with, and how fresh its evidence is. */
export interface DataInfo {
  source: "bundled" | "cache" | "pinned";
  version: string;
  /** When a downloaded bundle was built; null for the data shipped with the release. */
  createdAt: string | null;
  /** The most recent review date among the rules in use. */
  reviewedThrough: string;
  /** Days since the bundle was built, or since the evidence was last reviewed for bundled data. */
  ageDays: number;
  /** True when the data is older than 30 days. */
  stale: boolean;
}

/** The parts of a scan finding the lifecycle helpers (forecast, as-of, min-support) read. */
export interface LifecycleFinding {
  id: string;
  ruleId: string;
  detector: string;
  title: string;
  summary: string;
  severity: Severity;
  location: { path: string; line?: number };
  /** Matched version or release line, when the scanner can identify it unambiguously. */
  version?: string;
  deadline?: string;
  sources: EvidenceSource[];
}

/**
 * The parts of a scan result the lifecycle helpers read.
 * @deprecated Import from `@velella/ebb` instead; subpath imports will be removed in 1.0.
 */
export interface LifecycleScan {
  root: string;
  findings: readonly LifecycleFinding[];
}

/** Operational events a lifecycle milestone can cause for a service or resource. */
export const consequenceEventValues = [
  "deprecation",
  "maintenance-end",
  "security-end",
  "creation-block",
  "update-block",
  "billing",
  "forced-upgrade",
  "api-disablement",
  "shutdown",
] as const;

/** A lifecycle consequence event. */
export type ConsequenceEvent = (typeof consequenceEventValues)[number];

/** Operations a documented consequence can affect. */
export const consequenceOperationValues = ["create", "update", "deploy", "invoke", "use", "none"] as const;

/** An operation affected by a lifecycle milestone. */
export type ConsequenceOperation = (typeof consequenceOperationValues)[number];

/** The service or resource scope an operation acts on. */
export const consequenceScopeValues = [
  "runtime",
  "function",
  "service",
  "resource",
  "package",
  "account",
  "api",
] as const;

/** Scope of an affected operation. */
export type ConsequenceScope = (typeof consequenceScopeValues)[number];

/** Effective precision of a documented boundary. */
export const consequencePrecisionValues = ["day", "month", "range"] as const;

/** Precision of a consequence boundary date. */
export type ConsequenceDatePrecision = (typeof consequencePrecisionValues)[number];

/** Whether a boundary is documented, projected or conditional on other events. */
export const consequenceProjectionValues = ["documented", "projected", "conditional"] as const;

/** Projection status of a consequence boundary. */
export type ConsequenceProjection = (typeof consequenceProjectionValues)[number];

/** An inclusive UTC boundary whose exact day is uncertain. */
export interface ConsequenceRange {
  /** Earliest UTC day (YYYY-MM-DD) the boundary can apply. */
  from: string;
  /** Latest UTC day (YYYY-MM-DD) the boundary can apply. */
  to: string;
}

/** Source and locator for one consequence boundary. */
export interface ConsequenceSource {
  /** Human-readable title of the source document. */
  title: string;
  /** HTTPS URL of the source document. */
  url: string;
  /** UTC calendar day the source was accessed, when recorded. */
  accessedAt?: string;
  /** HTTPS URL of a preserved archive snapshot, when recorded. */
  archiveUrl?: string;
  /** UTC calendar day the archive snapshot was captured, when recorded. */
  archivedAt?: string;
  /** Locator of the exact claim in the source document. */
  pointer: string;
}

/** A milestone declared on a lifecycle rule. */
export interface ConsequenceMilestoneDefinition {
  /** Local identifier, unique within the rule. */
  id: string;
  /** Event or operation the boundary announces. */
  event: ConsequenceEvent;
  /** Operation affected by the boundary. */
  operation: ConsequenceOperation;
  /** Resource or service scope of the operation. */
  scope: ConsequenceScope;
  /** Exact boundary date (YYYY-MM-DD, or YYYY-MM for month precision). */
  date?: string;
  /** Inclusive uncertain boundary range, used instead of date when precision is range. */
  range?: ConsequenceRange;
  /** Precision of the boundary. */
  datePrecision: ConsequenceDatePrecision;
  /** Evidence status of the projected boundary. */
  projection: ConsequenceProjection;
  /** Source and locator of the documented boundary. */
  source: ConsequenceSource;
  /** Optional explanation shown by consumers. */
  note?: string;
}

/** An evaluated milestone in a consequence document or check match. */
export interface ConsequenceMilestone extends ConsequenceMilestoneDefinition {
  /** Rule that declared the milestone. */
  ruleId: string;
}

/** State of an operation at the requested UTC reference day. */
export const consequenceStatusValues = [
  "available",
  "deprecated",
  "restricted",
  "blocked",
  "uncertain",
  "unknown",
] as const;

/** Evaluated status of one operation and scope. */
export type ConsequenceStatus = (typeof consequenceStatusValues)[number];

/** One evaluated operation and the milestone IDs that support its status. */
export interface ConsequenceOperationState {
  /** Operation evaluated at the reference day. */
  operation: ConsequenceOperation;
  /** Scope of the operation. */
  scope: ConsequenceScope;
  /** Status at the reference day. */
  status: ConsequenceStatus;
  /** Evidence-linked milestone IDs that establish the status. */
  evidence: string[];
  /** Human-readable reason for the status. */
  reason: string;
}

/** Evaluated consequence milestones and operation states for a rule set at one day. */
export interface MatchConsequences {
  /** Milestones ordered by effective boundary, then precision and declaration order. */
  milestones: ConsequenceMilestone[];
  /** Operation states derived only from declared, evidenced milestones. */
  operations: ConsequenceOperationState[];
}
