import type { RuntimeSupport } from "./data-update/runtime-support.js";
import type { ReleaseLineState } from "./line-states.js";
/**
 * Stable result-model types shared by `check` and later schema work (#110).
 * Fields may grow; status values are never renamed.
 */

import type { NoSuccessor } from "./replacement-core.js";
import type {
  EvidenceSource,
  MatchConsequences,
  ReplacementItem,
  MigrationGuidance,
  ReplacementRequirements,
} from "./domain.js";
import { EbbError } from "./errors.js";
import { isIsoDate } from "./registry.js";
import type { UnmaintainedEvidence } from "./data-update/unmaintained.js";
import type { RuleConfidence } from "./confidence.js";
import type { SupportContextReport } from "./support-context.js";

/** Schema version for the v1 result model (#110). Never bump without a decision record. */
export const RESULT_SCHEMA_VERSION = 1 as const;

export const resultStatuses = [
  "ok",
  "deprecated",
  "unsupported",
  "end-of-life",
  "removed",
  "scheduled",
  "no-data",
] as const;

/**
 * A lifecycle verdict, `ok` when no rule matches a known component, or `no-data` when the component has no rules.
 * @deprecated Use CheckStatus from `@velella/ebb` instead.
 */
export type ResultStatus = (typeof resultStatuses)[number];

/**
 * The event on a matching rule (every status except `ok` and `no-data`).
 * @deprecated Use CheckEvent from `@velella/ebb` instead.
 */
export type ResultEvent = Exclude<ResultStatus, "ok" | "no-data">;

/**
 * One rule that matched a checked component version.
 * @deprecated Use CheckMatch from `@velella/ebb` instead.
 */
export interface ResultMatch {
  /**
   * Post-support OSV advisory IDs with no recorded same-line fix. Absent for unknown coverage.
   * @experimental
   */
  unpatchedAfterEol?: {
    /** Number of distinct advisory IDs. */
    count: number;
    /** UTC day of the package observation. */
    observedAt: string;
    /** Attribution for the advisory feed. */
    source: string;
    /** Public OSV records for the release line. */
    advisories: Array<{ id: string; url: string }>;
  };
  /**
   * Id of the matching registry rule.
   * @stable
   */
  ruleId: string;
  /** Present when the input resolved through a published PURL alias.
   * @stable
   */
  matchedVia?: "alias";
  /**
   * Lifecycle event on that rule, in `check`'s short form.
   * @stable
   */
  event: ResultEvent;
  /**
   * Deadline from the rule (`YYYY-MM-DD`), or `null` when undated.
   * When {@link datePrecision} is `"month"`, this is the last calendar day of that
   * month so `daysLeft` stays backward-compatible; consumers that display the
   * announced date should show `YYYY-MM`.
   * @stable
   */
  date: string | null;
  /**
   * Precision of the vendor-announced end date. `"month"` when the source
   * publishes only `YYYY-MM` (carried as `endOfLifeMonth` on the rule).
   * Omitted for day-precision or undated rules.
   * @experimental
   */
  datePrecision?: "day" | "month";
  /**
   * Whole UTC days from the result's `asOf` until `date`; `null` when past, undated, or `asOf` is omitted.
   * @experimental
   */
  daysLeft: number | null;
  /**
   * Suggested replacement from the rule, or `null` when none.
   * @stable
   */
  replacement: string | null;
  /**
   * Structured replacement targets from the rule.
   * @experimental
   */
  replacements?: ReplacementItem[];
  /** The recorded reason and source for an absent successor.
   * @experimental
   */
  noSuccessor?: NoSuccessor;
  /** Constraints, ordered steps and verification commands supplied by the rule.
   * @experimental
   */
  migration?: MigrationGuidance;
  /** Minimum runtime versions for the replacement.
   * @experimental
   */
  requires?: ReplacementRequirements;
  /**
   * Authoritative evidence pages the rule cites.
   * @stable
   */
  sources: EvidenceSource[];
  /**
   * Date (`YYYY-MM-DD`) a maintainer last reviewed the rule against its sources.
   * @stable
   */
  reviewedAt: string;
  /**
   * Confidence level of the rule match ("confirmed" | "likely" | "tentative").
   * @stable
   */
  confidence?: RuleConfidence;
  /**
   * Evidence-backed operational consequences declared by the rule.
   * Absent for legacy rules that only carry a single deadline.
   * @experimental
   */
  consequences?: MatchConsequences;
}

/**
 * Result of judging one component version against the active lifecycle rules.
 * @deprecated Use CheckResult from `@velella/ebb` instead.
 */
export interface Result {
  /**
   * Fixed version number of this result model (`1`).
   * @stable
   */
  schemaVersion: typeof RESULT_SCHEMA_VERSION;
  /**
   * Primary verdict (the most serious matching event; with no match, `"ok"` for a known component and
   * `"no-data"` for one with no rules).
   * @stable
   */
  status: ResultStatus;
  /**
   * Matching rules ordered by event seriousness then earliest date. Empty when `status` is `"ok"` or `"no-data"`.
   * @stable
   */
  matches: ResultMatch[];
  /**
   * The version argument exactly as given.
   * @stable
   */
  version: string;
  /**
   * The day `daysLeft` is measured from (`YYYY-MM-DD`), when supplied.
   * Omitted for the clock-free no-`asOf` form; never read from a system clock.
   * @experimental
   */
  asOf?: string;
  /**
   * Final date of vendor-backed extended or commercial support (YYYY-MM-DD), when a matching rule provides one.
   * @experimental
   */
  extendedSupportUntil?: string;
  /**
   * `"none"` when no rule is known for the component identity at any version. `status` is then
   * `"no-data"`, which is missing coverage and not evidence of support. Omitted when the component has rules.
   * @experimental
   */
  coverage?: "none";
  /**
   * Machine-readable reason for a `"no-data"` answer when the component has rules.
   * `"before-oldest-line"` means the version sorts before the oldest finished release line.
   * `"support-not-stated"` means the vendor's recorded support statement says nothing about this line.
   * @experimental
   */
  reason?: "before-oldest-line" | "support-not-stated";
  /** The vendor page a support statement was read from, when it decided the answer.
   * @experimental
   */
  supportStatement?: { url: string; accessedAt: string };
  /** Observations about maintenance, independent of the lifecycle verdict.
   * @experimental
   */
  unmaintainedEvidence?: UnmaintainedEvidence[];
  /** Latest package release, independent of the version checked.
   * @experimental
   */
  runtimeSupport?: RuntimeSupport;
  /** Activity of the checked version's release line, when `lineStates` covers it.
   * @experimental
   */
  lineState?: ReleaseLineState;
  /** Runtime compatibility on the observation date.
   * @experimental
   */
  runtimeStatus?: "no-data" | "compatible" | "stranded";
  /** Present only when every admitted runtime line has ended.
   * @experimental
   */
  stranded?: true;
  /** Independent upstream, distribution, managed-service and commercial coverage, when requested.
   * @experimental
   */
  supportContext?: SupportContextReport;
}

const MS_PER_DAY = 86_400_000;

function requireIsoDate(value: string): void {
  if (!isIsoDate(value)) throw new EbbError("invalid-date", `"${value}" is not a date (YYYY-MM-DD).`);
}

/**
 * Whole UTC days from `asOf` until a match `date` (`YYYY-MM-DD`).
 * Future dates return a positive integer; past or undated events return `null`.
 * Uses only the two date arguments — never the system clock.
 * Both `asOf` and a non-null `date` must be real calendar days; otherwise this throws.
 */
export function daysLeft(date: string | null, asOf: string): number | null {
  requireIsoDate(asOf);
  if (date === null) return null;
  requireIsoDate(date);
  if (date <= asOf) return null;
  return (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / MS_PER_DAY;
}
