/**
 * Public root entry point for `@velella/ebb`.
 *
 * @module
 */

export type { RuntimeSupport } from "./data-update/runtime-support.js";
export type { LineState, ReleaseLineState } from "./line-states.js";
export { type LineIndex, openLineIndex } from "./line-index.js";
export {
  type DependencyGraph,
  type DependencyGraphSource,
  type CargoFeatureData,
  type DependencyRelease,
  type LineDependencies,
  openDependencyGraph,
} from "./dependency-graph.js";
export {
  type TreeAtDateIssue,
  type TreeAtDateNode,
  type TreeAtDateOptions,
  type TreeAtDateResult,
  resolveTreeAtDate,
} from "./dependency-tree.js";
export {
  type FirstCleanRelease,
  type FirstCleanVersionOptions,
  type FirstCleanVersionResult,
  findFirstCleanVersion,
} from "./first-clean-version.js";
export {
  type DependencyPathStep,
  type OldLineDependency,
  type OldLineIntroducer,
  oldLineIntroducers,
} from "./chokepoints.js";

import {
  type CheckEvent,
  type CheckMatch,
  type CheckOptions,
  type CheckResult,
  type CheckStatus,
  type VersionlessCheckResult,
  check as checkFromSubpath,
} from "./check.js";
import { getActiveDataSync } from "./data-source.js";
import { setNodeLoaderProvider } from "./data/load.js";

// Connect active data resolver to the data loader subsystem in Node
setNodeLoaderProvider(getActiveDataSync);

export type { UnmaintainedEvidence } from "./data-update/unmaintained.js";
export {
  classifyPackageMaintenance,
  type PackageMaintenance,
  type PackageMaintenanceEvidence,
} from "./package-maintenance.js";
export type { CheckEvent, CheckMatch, CheckOptions, CheckResult, CheckStatus, VersionlessCheckResult };
export type {
  NormalizedSupportContext,
  SupportContext,
  SupportContextEntitlement,
  SupportContextFixReport,
  SupportContextLayer,
  SupportContextLayerReport,
  SupportContextReport,
  SupportContextSnapshot,
  SupportContextSource,
  SupportContextStatus,
} from "./support-context.js";

export {
  type CreateEbbOptions,
  type EbbInstance,
  type EcosystemDataInput,
  type EcosystemInput,
  createEbb,
} from "./create.js";

export { preload } from "./data/load.js";

/**
 * Judges a PURL, CPE 2.3 identifier, or product name against the active rules without network access.
 * @throws PurlError for an invalid PURL; CheckError for an unknown or ambiguous name.
 * @throws VersError for an invalid version; EbbError for an invalid UTC reference day.
 */
export function check(purlOrName: string, version: string, options?: CheckOptions): CheckResult;
/**
 * Judges a package using a positional UTC reference day.
 * @throws PurlError, CheckError, VersError, or EbbError using the same validation as the options overload.
 * @deprecated Use `check(purlOrName, version, { asOf })` instead.
 */
export function check(purlOrName: string, version: string, asOf?: string): CheckResult;
/** Uses the PURL or CPE version if present, or checks rules that cover every version. */
export function check(
  purlOrName: string,
  version?: string,
  options?: CheckOptions,
): CheckResult | VersionlessCheckResult;
export function check(
  purlOrName: string,
  version?: string,
  options?: CheckOptions | string,
): CheckResult | VersionlessCheckResult {
  return checkFromSubpath(purlOrName, version, options);
}

export {
  type AsOfClient,
  type AsOfOptions,
  asOf,
} from "./as-of.js";

export {
  type ReleaseLine,
  type ReleaseLineStatus,
  type SupportedVersionsOptions,
  type SupportedVersionsResult,
  type VersionRecommendation,
  supportedVersions,
} from "./pick-version.js";

export {
  type RangeCheckResult,
  type RangeMatch,
  type RangeStatus,
  checkRange,
} from "./check.js";

export {
  type CheckAllEntry,
  type CheckAllError,
  type CheckAllErrorCode,
  type CheckAllItem,
  type CheckAllResult,
  type CheckAllSummary,
  checkAll,
} from "./check-all.js";

export {
  type DecisionDiffDocument,
  type DecisionDiffEffect,
  type DecisionDiffEvaluation,
  type DecisionDiffOptions,
  type DecisionDiffReason,
  type DecisionDiffResult,
  type DecisionDiffRuleChanges,
  type DecisionDiffSnapshot,
  type DecisionDiffSnapshotIdentity,
  decisionDiff,
} from "./decision-diff.js";

export type {
  ConsequenceEvent,
  ConsequenceMilestone,
  ConsequenceMilestoneDefinition,
  ConsequenceOperation,
  ConsequenceDatePrecision,
  ConsequenceOperationState,
  ConsequenceProjection,
  ConsequenceRange,
  ConsequenceScope,
  ConsequenceSource,
  ConsequenceStatus,
  EvidenceSource,
  MatchConsequences,
  RelocatedReplacement,
  RelocationHop,
  RelocationPath,
  ReplacementItem,
  ReplacementKind,
  Severity,
} from "./domain.js";
export {
  type LifecycleConsequencesDocument,
  type TimelineOptions,
  timeline,
} from "./timeline.js";
export type { EbbErrorCode } from "./errors.js";
export type { RuleConfidence } from "./confidence.js";
export type { LifecycleEvent, RegistryV2Rule, Provenance, ProvenanceMethod } from "./registry.js";
export type { RuleFieldChange } from "./diff.js";
export type { DataSourceOptions } from "./data-source.js";
export type { DataBundle } from "./data-bundle.js";
export { replacementFor, replacementsFor, type ReplacementDetails, type NoSuccessor } from "./replacement.js";
export type { Result, ResultEvent, ResultMatch, ResultStatus } from "./result.js";
export {
  type Rule,
  type RuleEvent,
  type RulesForOptions,
  rulesFor,
} from "./rules-for.js";

export {
  type UpcomingItem,
  type UpcomingOptions,
  type UpcomingResult,
  upcoming,
} from "./upcoming.js";

export {
  type RecentItem,
  type RecentOptions,
  type RecentResult,
  recent,
} from "./recent.js";

export { type ToICalOptions, toICal } from "./export/ical.js";

export {
  type StaleFinding,
  type StaleOptions,
  type StaleResult,
  stale,
} from "./stale.js";

export {
  type SourceEntry,
  type SourceHealthStatus,
  type SourcesOfOptions,
  type SourcesOfResult,
  sourcesOf,
} from "./sources-of.js";
