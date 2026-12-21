import { normalizeVersionInput, resolveCandidateRules, ruleMatchesVersion } from "./check-core.js";
import { check } from "./check.js";
import {
  evaluateRuleConsequences,
  legacyCheckMilestone,
  legacyConsequenceMilestones,
  sortConsequenceMilestones,
  summarizeConsequenceOperations,
} from "./consequences.js";
import type { ConsequenceMilestone, ConsequenceOperationState } from "./domain.js";
import { EbbError } from "./errors.js";
import { normalizePurl, parsePurl, purlIdentity } from "./purl.js";
import { isIsoDate, type RegistryV2Rule } from "./registry.js";

/** Options for {@link timeline}. */
export interface TimelineOptions {
  /** UTC reference day (YYYY-MM-DD); defaults to today's UTC day. */
  asOf?: string;
  /** Custom rule list for fixed-input evaluation instead of active data. */
  readonly rules?: readonly RegistryV2Rule[];
}

/** Offline lifecycle consequences document for one component version at one UTC day. */
export interface LifecycleConsequencesDocument {
  /** Schema version of this consequences document. */
  schemaVersion: "ebb.lifecycle-consequences.v1";
  /** Canonical query resolved once for this evaluation. */
  query: {
    /** Versionless canonical PURL. */
    purl: string;
    /** Evaluated version string. */
    version: string;
    /** UTC reference day (YYYY-MM-DD). */
    asOf: string;
  };
  /** Evidence-backed milestones ordered by effective date and precision. */
  milestones: ConsequenceMilestone[];
  /** Operation states derived only from declared milestone evidence. */
  operations: ConsequenceOperationState[];
}

function lastDayOfMonth(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  return new Date(Date.UTC(year!, mon!, 0)).toISOString().slice(0, 10);
}

function legacyRuleMilestones(rule: RegistryV2Rule): ConsequenceMilestone[] {
  const month = rule.endOfLifeMonth;
  const deadline = rule.deadline ?? (month ? lastDayOfMonth(month) : null);
  return legacyConsequenceMilestones(
    rule.id,
    rule.event,
    deadline,
    month ? "month" : undefined,
    rule.sources,
    rule.estimated === true,
  ).milestones;
}

function evaluateRules(rules: readonly RegistryV2Rule[], version: string, asOf: string): ConsequenceMilestone[] {
  const normalised = normalizeVersionInput(version);
  const milestones: ConsequenceMilestone[] = [];
  for (const rule of rules) {
    if (!ruleMatchesVersion(rule, version, normalised)) continue;
    const evaluated = evaluateRuleConsequences(rule, asOf);
    if (evaluated) milestones.push(...evaluated.milestones);
    else milestones.push(...legacyRuleMilestones(rule));
  }
  return sortConsequenceMilestones(milestones);
}

function resolveQuery(purlOrName: string, version?: string): { purl: string; version: string; identity: string } {
  const trimmed = purlOrName.trim();
  if (trimmed.toLowerCase().startsWith("pkg:")) {
    const parsed = parsePurl(normalizePurl(trimmed));
    const resolvedVersion = version ?? parsed.version;
    if (!resolvedVersion) throw new EbbError("invalid-version", `Version is required for "${trimmed}".`);
    const identity = purlIdentity(parsed);
    return { purl: identity, identity, version: resolvedVersion };
  }
  if (!version) throw new EbbError("invalid-version", `Version is required for "${trimmed}".`);
  return { purl: trimmed, identity: trimmed, version };
}

/**
 * Returns independent evidence-backed milestones and operation states for one component version.
 * Legacy rules keep their single-deadline behavior; structured rules expose their declared milestones.
 */
export function timeline(purl: string, version?: string, options: TimelineOptions = {}): LifecycleConsequencesDocument {
  const asOf = options.asOf ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(asOf)) {
    throw new EbbError("invalid-date", `"${asOf}" is not a date (YYYY-MM-DD).`);
  }
  const resolved = resolveQuery(purl, version);

  if (options.rules) {
    const candidates = options.rules.filter(
      (rule) =>
        rule.purl === resolved.purl || rule.purl === resolved.identity || purlIdentity(rule.purl) === resolved.identity,
    );
    const canonicalPurl = candidates[0]?.purl ?? resolved.purl;
    const milestones = evaluateRules(candidates, resolved.version, asOf);
    return {
      schemaVersion: "ebb.lifecycle-consequences.v1",
      query: { purl: canonicalPurl, version: resolved.version, asOf },
      milestones,
      operations: summarizeConsequenceOperations(milestones, asOf),
    };
  }

  const result = check(purl, resolved.version, asOf);
  let canonicalPurl = resolved.purl;
  if (!purl.trim().toLowerCase().startsWith("pkg:")) {
    try {
      canonicalPurl = resolveCandidateRules(purl)[0]?.purl ?? canonicalPurl;
    } catch {
      // Keep the supplied name when no component rules resolve.
    }
  }
  const milestones: ConsequenceMilestone[] = [];
  for (const match of result.matches) {
    if (match.consequences) {
      milestones.push(...match.consequences.milestones);
    } else {
      const fallback = legacyCheckMilestone(
        match.ruleId,
        match.event as Parameters<typeof legacyCheckMilestone>[1],
        match.date,
        match.datePrecision,
        match.sources,
      );
      if (fallback) milestones.push(fallback);
    }
  }
  const sorted = sortConsequenceMilestones(milestones);
  return {
    schemaVersion: "ebb.lifecycle-consequences.v1",
    query: { purl: canonicalPurl, version: resolved.version, asOf },
    milestones: sorted,
    operations: summarizeConsequenceOperations(sorted, asOf),
  };
}
