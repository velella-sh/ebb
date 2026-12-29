import { checkRuntimeSupport } from "./data-update/runtime-support.js";
/**
 * Compatibility mapping from the legacy {@link LookupResult} (`lookupProduct`) shape
 * to the stable v1 {@link Result} model (#119).
 */

import { unpatchedAfterEol } from "./data-update/unpatched.js";
import { beforeOldestFinishedLine, checkCandidates, normalizeVersionInput, orderMatches } from "./check.js";
import { BUNDLED_ECOSYSTEMS } from "./data-bundle.js";
import { type ActiveData, getActiveDataSync } from "./data-source.js";
import type { ConsequenceMilestoneDefinition, ReplacementItem } from "./domain.js";
import { evaluateRuleConsequences } from "./consequences.js";
import { checkUnmaintained, type UnmaintainedEvidence } from "./data-update/unmaintained.js";
import { EbbError } from "./errors.js";
import type { LookupFinding, LookupResult } from "./lookup.js";
import { genericRuleAlias } from "./purl-alias.js";
import { normalizePurl, purlIdentity, PurlError } from "./purl.js";
import { type LifecycleEvent, validateRegistryV2 } from "./registry.js";
import {
  daysLeft as daysUntil,
  RESULT_SCHEMA_VERSION,
  type Result,
  type ResultEvent,
  type ResultMatch,
  type ResultStatus,
} from "./result.js";
import { judgeStatement } from "./support-statement.js";
import { confidenceOf, type RuleConfidence } from "./confidence.js";

const eventByLifecycle: Record<LifecycleEvent, ResultEvent> = {
  deprecated: "deprecated",
  "end-of-support": "unsupported",
  "end-of-life": "end-of-life",
  removed: "removed",
  "scheduled-end-of-life": "scheduled",
  "end-of-active-support": "scheduled",
  "end-of-extended-support": "scheduled",
};

interface ActiveRuleMeta extends Pick<ResultMatch, "unpatchedAfterEol" | "noSuccessor" | "migration" | "requires"> {
  reviewedAt: string;
  order: number;
  datePrecision?: "day" | "month";
  confidence?: RuleConfidence;
  replacements?: ReplacementItem[];
  unmaintainedEvidence?: UnmaintainedEvidence[];
  consequences?: ConsequenceMilestoneDefinition[];
}

let ruleMetaById: Map<string, ActiveRuleMeta> | undefined;
let indexedFrom: ActiveData | undefined;

function endOfLifeMonthFromRule(rule: { [key: string]: unknown }): string | undefined {
  if (typeof rule.endOfLifeMonth === "string") return rule.endOfLifeMonth;
  for (const [key, value] of Object.entries(rule)) {
    if (!key.startsWith("x-") || typeof value !== "object" || value === null) continue;
    const month = (value as Record<string, unknown>).endOfLifeMonth;
    if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) return month;
  }
  return undefined;
}

function activeRuleMeta(): Map<string, ActiveRuleMeta> {
  const data = getActiveDataSync();
  if (ruleMetaById !== undefined && indexedFrom === data) return ruleMetaById;
  const map = new Map<string, ActiveRuleMeta>();
  let order = 0;
  for (const ecosystem of BUNDLED_ECOSYSTEMS) {
    const rules = validateRegistryV2(data.readSync(`registry/${ecosystem}.json`)).rules;
    for (const rule of rules) {
      const month = endOfLifeMonthFromRule(rule as unknown as { [key: string]: unknown });
      const meta: ActiveRuleMeta = { reviewedAt: rule.provenance.reviewedAt, order, confidence: confidenceOf(rule) };
      const observation = unpatchedAfterEol(rule);
      if (observation) meta.unpatchedAfterEol = observation;
      if (month !== undefined) meta.datePrecision = "month";
      if (rule.replacements && rule.replacements.length > 0) meta.replacements = rule.replacements;
      if (rule.noSuccessor) meta.noSuccessor = rule.noSuccessor;
      if (rule.migration) meta.migration = rule.migration;
      if (rule.requires) meta.requires = rule.requires;
      if (rule.unmaintainedEvidence) meta.unmaintainedEvidence = rule.unmaintainedEvidence;
      if (rule.consequences?.length) meta.consequences = rule.consequences;
      map.set(rule.id, meta);
      order += 1;
    }
  }
  ruleMetaById = map;
  indexedFrom = data;
  return map;
}

function toResultMatch(finding: LookupFinding, meta: ActiveRuleMeta, asOf: string | undefined): ResultMatch {
  const date = finding.deadline ?? null;
  const match: ResultMatch = {
    ruleId: finding.ruleId,
    event: eventByLifecycle[finding.event],
    date,
    daysLeft: asOf === undefined ? null : daysUntil(date, asOf),
    replacement: finding.replacement ?? null,
    sources: finding.sources,
    reviewedAt: meta.reviewedAt,
  };
  if (meta.unpatchedAfterEol && (!asOf || asOf >= meta.unpatchedAfterEol.observedAt)) {
    match.unpatchedAfterEol = structuredClone(meta.unpatchedAfterEol);
  }
  if (meta.confidence !== undefined) match.confidence = meta.confidence;
  if (meta.datePrecision !== undefined) match.datePrecision = meta.datePrecision;
  if (meta.replacements !== undefined) match.replacements = meta.replacements;
  if (meta.noSuccessor) match.noSuccessor = meta.noSuccessor;
  if (meta.migration) match.migration = meta.migration;
  if (meta.requires) match.requires = meta.requires;
  if (meta.consequences?.length) {
    const consequences = evaluateRuleConsequences({ id: finding.ruleId, consequences: meta.consequences }, asOf);
    if (consequences) match.consequences = consequences;
  }
  return match;
}

function matchesGenericAlias(query: string, product: string): boolean {
  if (!query.toLowerCase().startsWith("pkg:generic/")) return false;
  try {
    return genericRuleAlias(purlIdentity(normalizePurl(query))) === product;
  } catch (error) {
    if (error instanceof PurlError) return false;
    throw error;
  }
}

function statusFromOrderedMatches(matches: readonly ResultMatch[]): ResultStatus {
  const primary = matches[0];
  return primary === undefined ? "ok" : primary.event;
}

/**
 * Maps a legacy {@link LookupResult} (from `lookupProduct`) into a v1 {@link Result}.
 * Requires a non-empty version on `old` (`old.version ?? old.query.version`), looks up each
 * finding's non-optional `reviewedAt` and tie-break order in active registry data, and
 * orders matches by event seriousness then earliest date to match {@link check}.
 *
 * Pass `asOf` (`YYYY-MM-DD`) to populate `daysLeft` and `Result.asOf`; omit it for the
 * clock-free two-argument contract. Invalid `asOf` values throw.
 */
export function fromLookupProduct(old: LookupResult, asOf?: string): Result {
  // Validate asOf even when findings are empty, matching check().
  if (asOf !== undefined) daysUntil(null, asOf);

  const version = old.version ?? old.query.version;
  if (version === undefined || version.trim().length === 0) {
    throw new EbbError("internal", "Cannot map LookupResult to Result without a non-empty version.");
  }

  const metaById = old.findings.length === 0 ? undefined : activeRuleMeta();
  const entries = old.findings.map((finding, index) => {
    const meta = metaById?.get(finding.ruleId);
    if (meta === undefined) {
      throw new EbbError(
        "internal",
        `Cannot map finding "${finding.ruleId}": missing active rule provenance for reviewedAt.`,
      );
    }
    return { finding, meta, index };
  });

  // Restore registry order on equal (event, date) groups because lookupProduct breaks ties alphabetically.
  entries.sort((left, right) => left.meta.order - right.meta.order || left.index - right.index);

  const aliased = matchesGenericAlias(old.query.name, old.product.purl);
  const matches = orderMatches(
    entries.map(({ finding, meta }) => ({
      ...toResultMatch(finding, meta, asOf),
      ...(aliased && { matchedVia: "alias" as const }),
    })),
  );
  const extFinding = old.findings.find((f) => f.event === "end-of-extended-support");
  const extendedSupportUntil = extFinding?.deadline;
  let status = statusFromOrderedMatches(matches);
  if (extendedSupportUntil) {
    if (asOf !== undefined) {
      if (asOf >= extendedSupportUntil) {
        status = "end-of-life";
      } else if (status === "end-of-life") {
        status = "unsupported";
      }
    } else if (status === "end-of-life") {
      status = "unsupported";
    }
  }

  const { rules: candidates, runtime, evidence, statement } = checkCandidates(old.product.purl);
  let reason: Result["reason"];
  if (status === "ok" && beforeOldestFinishedLine(candidates, version, normalizeVersionInput(version))) {
    status = "no-data";
    reason = "before-oldest-line";
  }
  return {
    schemaVersion: RESULT_SCHEMA_VERSION,
    ...checkRuntimeSupport(runtime, asOf),
    ...checkUnmaintained(
      evidence,
      entries.map(({ meta }) => meta),
      asOf,
    ),
    status,
    matches,
    version,
    ...(asOf !== undefined ? { asOf } : {}),
    ...(extendedSupportUntil !== undefined ? { extendedSupportUntil } : {}),
    ...(reason !== undefined ? { reason } : {}),
    ...(reason === undefined ? judgeStatement(statement, status, normalizeVersionInput(version)) : {}),
  };
}
