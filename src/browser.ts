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
/**
 * Browser and Edge entry point for `@velella/ebb`.
 * Zero Node.js dependencies; works in Chromium, Firefox, WebKit,
 * Cloudflare Workers, Vercel Edge, Deno, and Bun.
 *
 * @module
 */

import {
  type CheckEvent,
  type CheckMatch,
  type CheckOptions,
  type CheckResult,
  type CheckStatus,
  type VersionlessCheckResult,
  check as checkImpl,
} from "./check-core.js";
import { createBundledLoader } from "./data/bundled-loader.js";
import { setDataLoader } from "./data/load.js";

// Ensure bundled in-memory data loader is active by default in browser/edge
setDataLoader(createBundledLoader());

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

export { createBundledLoader } from "./data/bundled-loader.js";

export {
  type DataLoader,
  type FetchLoaderOptions,
  createFetchLoader,
  createJsonLoader,
} from "./data/loader.js";

export {
  BUNDLED_ECOSYSTEMS,
  type BundledEcosystem,
} from "./data/ecosystems.js";

export {
  getDataLoader,
  getDataLoaderVersion,
  isEcosystemLoaded,
  loadEcosystem,
  preload,
  setDataLoader,
} from "./data/load.js";

export {
  type ApiComponentDocument,
  type FetchRuleOptions,
  DEFAULT_STATIC_API_BASE_URL,
  fetchComponent,
  fetchRule,
  purlToApiPath,
} from "./api.js";

/**
 * Judges a PURL, CPE 2.3 identifier, or product name against the active rules without network access.
 */
export function check(purlOrName: string, version: string, options?: CheckOptions): CheckResult;
/**
 * Judges a package using a positional UTC reference day.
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
  return checkImpl(purlOrName, version, options);
}

export {
  type RangeCheckResult,
  type RangeMatch,
  type RangeStatus,
  checkRange,
} from "./check-core.js";

export {
  type CheckAllEntry,
  type CheckAllError,
  type CheckAllErrorCode,
  type CheckAllItem,
  type CheckAllResult,
  type CheckAllSummary,
  checkAll,
} from "./check-all-core.js";

export type { EvidenceSource } from "./domain.js";
export type { EbbErrorCode } from "./errors.js";
export { replacementFor, type ReplacementDetails, type NoSuccessor } from "./replacement-core.js";
export {
  type ReleaseLine,
  type ReleaseLineStatus,
  type SupportedVersionsOptions,
  type SupportedVersionsResult,
  type VersionRecommendation,
  supportedVersions,
} from "./pick-version.js";
export type { Result, ResultEvent, ResultMatch, ResultStatus } from "./result.js";
export {
  type Rule,
  type RuleEvent,
  type RulesForOptions,
  rulesFor,
} from "./rules-for-core.js";

export { type ToICalOptions, toICal } from "./export/ical.js";
