import { evaluateRuleConsequences } from "./consequences.js";
import { checkRuntimeSupport } from "./data-update/runtime-support.js";
import { checkUnmaintained } from "./data-update/unmaintained.js";
/**
 * `asOf(date)`: scoped client to evaluate lifecycle rules as of a past or future calendar date.
 * Replays rules observed on or before `date`, and judges scheduled events relative to `date`.
 */

import {
  beforeOldestFinishedLine,
  type CheckEvent,
  type CheckMatch,
  type CheckResult,
  normalizeVersionInput,
  orderMatches,
  resolveVersionForCheck,
  ruleMatchesVersion,
  checkCandidates,
  statusFromMatches,
} from "./check-core.js";
import { judgeStatement } from "./support-statement.js";
import { type CheckAllItem, type CheckAllResult, checkAllWith } from "./check-all-core.js";
import { EbbError } from "./errors.js";
import {
  deadlineForVersion,
  isIsoDate,
  isSourceUsageRule,
  type LifecycleEvent,
  type RegistryV2Rule,
} from "./registry.js";
import { daysLeft as daysUntil, RESULT_SCHEMA_VERSION } from "./result.js";
import { type Rule, type RulesForOptions, rulesFor } from "./rules-for-core.js";
import { type UpcomingOptions, type UpcomingResult, upcoming } from "./upcoming.js";
import { type SourcesOfResult, sourcesOf } from "./sources-of.js";
import { type SupportedVersionsResult, supportedVersions as supportedVersionsQuery } from "./pick-version.js";

// Legacy types preserved for subpath backwards compatibility
import type { LifecycleScan } from "./domain.js";

const REACHED_SEVERITY = "high" as const;

/** Selects the data used by a historical lifecycle client. */
export interface AsOfOptions {
  /** Custom list of rules to inspect instead of reading active registry data. */
  readonly rules?: readonly Rule[] | undefined;
}

/** Lifecycle queries evaluated at one fixed UTC calendar day. */
export interface AsOfClient {
  /** The reference date (YYYY-MM-DD) this client evaluates against. */
  readonly asOf: string;
  /** Judges a package at `version` against lifecycle rules as of this date. */
  check(purlOrName: string, version: string): CheckResult;
  /** Judges an iterable of components against lifecycle rules as of this date. */
  checkAll(items: Iterable<CheckAllItem>): CheckAllResult;
  /** Returns lifecycle rules that apply to a component as of this date. */
  rulesFor(purl: string, options?: RulesForOptions): Rule[];
  /** Returns recommended replacement for a deprecated package as of this date, or null. */
  replacementFor(purl: string, version: string): string | null;
  /** Returns upcoming lifecycle events starting from this date. */
  upcoming(options?: Omit<UpcomingOptions, "asOf">): UpcomingResult;
  /** Returns evidence sources and review provenance for a rule as of this date. */
  sourcesOf(ruleId: string): SourcesOfResult;
  /** Release lines and the recommendation, classified on this date. */
  supportedVersions(purlOrName: string): SupportedVersionsResult;
}

function requireIsoDate(value: string): void {
  if (!isIsoDate(value)) {
    throw new EbbError("invalid-date", `"${value}" is not a date (YYYY-MM-DD).`);
  }
}

function mapLifecycleToCheckEvent(event: LifecycleEvent): CheckEvent {
  switch (event) {
    case "deprecated":
      return "deprecated";
    case "end-of-support":
      return "unsupported";
    case "end-of-life":
      return "end-of-life";
    case "removed":
      return "removed";
    case "end-of-active-support":
    case "scheduled-end-of-life":
    case "end-of-extended-support":
      return "scheduled";
  }
}

function filterCandidatesFromRules(purlOrName: string, rules: readonly RegistryV2Rule[]): readonly RegistryV2Rule[] {
  if (purlOrName.toLowerCase().startsWith("pkg:")) {
    const atIdx = purlOrName.lastIndexOf("@");
    const basePurl = atIdx !== -1 ? purlOrName.slice(0, atIdx) : purlOrName;
    return rules.filter((r) => r.purl === basePurl || purlOrName.startsWith(`${r.purl}@`));
  }
  return rules.filter((r) => r.ecosystem === purlOrName || r.purl.includes(`/${purlOrName}`));
}

function filterRulesFromCustom(purl: string, rules: readonly RegistryV2Rule[]): Rule[] {
  const atIdx = purl.lastIndexOf("@");
  const basePurl = atIdx !== -1 ? purl.slice(0, atIdx) : purl;
  return rules.filter((r) => r.purl === basePurl || purl.startsWith(`${r.purl}@`));
}

/**
 * Creates a scoped client to query Ebb's knowledge as of `date` (YYYY-MM-DD in UTC).
 * - Hides rules observed after `date` (`provenance.observedAt > date`).
 * - Judges scheduled events relative to `date`: scheduled events whose deadline is
 *   on or before `date` are evaluated as ended (`end-of-life`).
 * - Replays deterministic verdicts for past dates and allows future dates for planning.
 */
export function asOf(date: string, options?: AsOfOptions): AsOfClient {
  requireIsoDate(date);

  const customRules = options?.rules;

  function evaluateCheck(purlOrName: string, version: string): CheckResult {
    const {
      rules: candidates,
      matchedVia,
      evidence,
      runtime,
      statement,
    } = customRules !== undefined
      ? {
          rules: filterCandidatesFromRules(purlOrName, customRules).filter((rule) => !isSourceUsageRule(rule)),
          matchedVia: undefined,
          evidence: undefined,
          runtime: undefined,
          statement: undefined,
        }
      : checkCandidates(purlOrName);

    const normalised = resolveVersionForCheck(purlOrName, version);
    const effectiveVersion = normalised === normalizeVersionInput(version) ? version : normalised;

    // Hide rules observed after date
    const visibleCandidates = candidates.filter((rule) => rule.provenance.observedAt <= date);
    const matching = visibleCandidates.filter((rule) => ruleMatchesVersion(rule, effectiveVersion, normalised));

    const matches: CheckMatch[] = [];
    for (const rule of matching) {
      const isScheduled = rule.event === "scheduled-end-of-life" || rule.event === "end-of-extended-support";
      const ruleDate = deadlineForVersion(rule, normalised) ?? null;
      const deadlineReached = isScheduled && ruleDate !== null && ruleDate <= date;

      const event: CheckEvent = deadlineReached ? "end-of-life" : mapLifecycleToCheckEvent(rule.event);

      const days = ruleDate === null ? null : daysUntil(ruleDate, date);

      const matchItem: CheckMatch = {
        ruleId: rule.id,
        ...(matchedVia ? { matchedVia } : {}),
        event,
        date: ruleDate,
        daysLeft: days,
        replacement: rule.replacement ?? null,
        sources: rule.sources,
        reviewedAt: rule.provenance.reviewedAt,
      };
      if (rule.replacements && rule.replacements.length > 0) {
        matchItem.replacements = rule.replacements;
      }
      if (rule.consequences?.length) {
        const consequences = evaluateRuleConsequences(rule, date);
        if (consequences) matchItem.consequences = consequences;
      }

      matches.push(matchItem);
    }

    const ordered = orderMatches(matches);
    const extRule = matching.find((rule) => rule.event === "end-of-extended-support");
    const extendedSupportUntil = extRule?.deadline;
    let status: CheckResult["status"] = candidates.length === 0 ? "no-data" : statusFromMatches(ordered);
    let reason: CheckResult["reason"];
    if (status === "ok" && beforeOldestFinishedLine(visibleCandidates, effectiveVersion, normalised)) {
      status = "no-data";
      reason = "before-oldest-line";
    }
    if (extendedSupportUntil) {
      if (date >= extendedSupportUntil) {
        status = "end-of-life";
      } else if (status === "end-of-life") {
        status = "unsupported";
      }
    }
    return {
      schemaVersion: RESULT_SCHEMA_VERSION,
      ...checkUnmaintained(evidence, matching, date),
      ...checkRuntimeSupport(runtime ?? candidates.find((r) => r.runtimeSupport)?.runtimeSupport, date),
      status,
      matches: ordered,
      version,
      asOf: date,
      ...(extendedSupportUntil !== undefined ? { extendedSupportUntil } : {}),
      ...(reason !== undefined ? { reason } : {}),
      ...(candidates.length === 0 ? { coverage: "none" as const } : {}),
      // A statement read after `date` was not known then.
      ...(reason === undefined && statement && statement.source.accessedAt <= date
        ? judgeStatement(statement, status, normalised)
        : {}),
    };
  }

  function evaluateCheckAll(items: Iterable<CheckAllItem>): CheckAllResult {
    return checkAllWith(items, (purl, version) => evaluateCheck(purl, version));
  }

  function evaluateRulesFor(purl: string, rulesForOpts?: RulesForOptions): Rule[] {
    const allRules = customRules !== undefined ? filterRulesFromCustom(purl, customRules) : rulesFor(purl);

    const visible = allRules.filter((rule) => rule.provenance.observedAt <= date);

    const adjusted = visible.map((rule) => {
      if (rule.event === "scheduled-end-of-life" && rule.deadline !== undefined && rule.deadline <= date) {
        return {
          ...rule,
          event: "end-of-life" as const,
          severity: REACHED_SEVERITY,
        };
      }
      return rule;
    });

    const eventFilter = rulesForOpts?.event;
    if (eventFilter === undefined) return adjusted;
    return adjusted.filter((rule) => rule.event === eventFilter);
  }

  function evaluateReplacementFor(purl: string, version: string): string | null {
    const res = evaluateCheck(purl, version);
    const match = res.matches.find((m) => m.replacement !== null);
    return match?.replacement ?? null;
  }

  function evaluateUpcoming(upcomingOpts?: Omit<UpcomingOptions, "asOf">): UpcomingResult {
    return upcoming({
      ...upcomingOpts,
      asOf: date,
      rules: customRules,
    });
  }

  return {
    asOf: date,
    check: evaluateCheck,
    checkAll: evaluateCheckAll,
    rulesFor: evaluateRulesFor,
    replacementFor: evaluateReplacementFor,
    upcoming: evaluateUpcoming,
    sourcesOf: (ruleId: string) => sourcesOf(ruleId, { asOf: date, rules: customRules }),
    supportedVersions: (purlOrName: string) => supportedVersionsQuery(purlOrName, { asOf: date, rules: customRules }),
  };
}

/**
 * Projects a scan onto a future day: each announced end of life whose deadline is on or before `asOf` is
 * reported as the ended line it will be, at end-of-life severity. Finding identity never changes, so
 * baselines still match. The scan itself stays clock-free; this is an explicit, deterministic step.
 */
export async function applyAsOf<Scan extends LifecycleScan>(
  result: Scan,
  asOfDate: string,
  rules?: readonly RegistryV2Rule[] | Promise<readonly RegistryV2Rule[]>,
): Promise<Scan & { asOf: string }> {
  const resolvedRules = rules ?? (await import("./bundled-rules.js")).bundledRules();
  const reached = new Set(
    (await resolvedRules)
      .filter(
        (rule) => rule.event === "scheduled-end-of-life" && rule.deadline !== undefined && rule.deadline <= asOfDate,
      )
      .map((rule) => rule.id),
  );
  return {
    ...result,
    asOf: asOfDate,
    findings: result.findings.map((finding) =>
      reached.has(finding.ruleId)
        ? {
            ...finding,
            severity: REACHED_SEVERITY,
            summary: `As of ${asOfDate}, this has ended (deadline ${finding.deadline}). ${finding.summary}`,
          }
        : finding,
    ),
  };
}
