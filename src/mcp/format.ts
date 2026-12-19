import { errorDetails, errorText } from "../errors.js";
import type { McpToolResult } from "./types.js";
import { endOfLifeMonthFromRule } from "../check-core.js";
import { canonicalRuleUrl } from "../site-routes.js";
import type { CheckAllEntry, CheckAllResult, CheckMatch, CheckResult } from "../index.js";
import { sourcesOf } from "../index.js";
import { confidenceOf, type RuleConfidence } from "../confidence.js";
import type { RegistryV2Rule } from "../registry.js";
import { dataStatus } from "../data-status.js";
import { loadEcosystemSync } from "../data/load.js";

export interface FormattedMatch extends CheckMatch {
  reviewer: string | null;
  reviewedAt: string;
  confidence: RuleConfidence;
  confidenceNote?: string | null;
  verificationAdvice?: string;
}

export interface FormattedCheckResult extends Omit<CheckResult, "matches"> {
  matches: FormattedMatch[];
  provenance: {
    sources: string[];
    reviewers: string[];
  };
  dataVersion?: string;
  verificationAdvice?: string;
  message?: string;
  ecosystem?: string;
  ecosystemRules?: number;
}

export function withLifecycleFields<T extends Pick<FormattedCheckResult, "matches" | "provenance">>(
  result: T,
): T & { sourceUrls: string[]; matches: (FormattedMatch & { deadline: string | null })[] } {
  return {
    ...result,
    sourceUrls: result.provenance.sources,
    matches: result.matches.map((match) => ({ ...match, deadline: match.date })),
  };
}

// Use the same decoded registries as the queries, including packed data.
// Key by the loaded array so changing the active dataset invalidates the index.
const byId = new WeakMap<readonly RegistryV2Rule[], Map<string, RegistryV2Rule>>();

export function evidenceRule(ecosystem: string, id: string) {
  const rules = loadEcosystemSync(ecosystem);
  let index = byId.get(rules);
  if (!index) {
    index = new Map(rules.map((rule) => [rule.id, rule]));
    byId.set(rules, index);
  }
  return index.get(id);
}

type RuleEvidence = Pick<RegistryV2Rule, "migration" | "noSuccessor" | "replacements"> & { datePrecision?: "month" };

export function ruleEvidence(rule?: RegistryV2Rule): RuleEvidence {
  if (!rule) return {};
  return {
    ...(rule.migration && { migration: rule.migration }),
    ...(rule.noSuccessor && { noSuccessor: rule.noSuccessor }),
    ...(rule.replacements?.length && { replacements: rule.replacements }),
    ...(endOfLifeMonthFromRule(rule) && { datePrecision: "month" as const }),
  };
}

export function formatCheckResult(result: CheckResult): FormattedCheckResult {
  const sourceUrls = new Set<string>();
  const reviewerNames = new Set<string>();
  let hasTentative = false;

  const formattedMatches: FormattedMatch[] = result.matches.map((match) => {
    let meta: RegistryV2Rule | undefined;
    let reviewer: string | null = null;
    const canonicalUrl = canonicalRuleUrl(match.ruleId);

    let matchSources = match.sources;
    try {
      const so = sourcesOf(match.ruleId);
      reviewer = so.provenance?.reviewer ?? null;
      if (so?.sources && so.sources.length > 0) {
        matchSources = so.sources as unknown as typeof match.sources;
      }
      meta = evidenceRule(so.ecosystem, match.ruleId);
    } catch {
      // Keep match.sources on error
    }

    if (reviewer) reviewerNames.add(reviewer);

    for (const source of matchSources) {
      if (source?.url) {
        sourceUrls.add(source.url);
      }
    }

    const confidence: RuleConfidence =
      match.confidence ?? meta?.confidence ?? confidenceOf(match as unknown as RegistryV2Rule);
    const confidenceNote = meta?.confidenceNote ?? null;
    const isTentative = confidence === "tentative";
    if (isTentative) {
      hasTentative = true;
    }

    const formattedMatch: FormattedMatch = {
      ...ruleEvidence(meta),
      ...(canonicalUrl && { canonicalUrl }),
      ...match,
      sources: matchSources,
      reviewer,
      reviewedAt: match.reviewedAt ?? meta?.provenance.reviewedAt ?? "",
      confidence,
      ...(confidenceNote ? { confidenceNote } : {}),
      ...(isTentative
        ? {
            verificationAdvice:
              "This finding has tentative confidence. Verify it against primary sources before acting on it.",
          }
        : {}),
    };

    return formattedMatch;
  });

  let currentDataVersion: string | undefined;
  try {
    currentDataVersion = dataStatus().version;
  } catch {
    // fallback if dataStatus cannot resolve
  }

  return {
    ...result,
    matches: formattedMatches,
    ...(currentDataVersion ? { dataVersion: currentDataVersion } : {}),
    provenance: {
      sources: Array.from(sourceUrls),
      reviewers: Array.from(reviewerNames),
    },
    ...(hasTentative
      ? {
          verificationAdvice:
            "One or more findings have tentative confidence: please verify them against primary documentation before taking action.",
        }
      : {}),
  };
}

export function formatCheckAllResult(result: CheckAllResult): {
  results: Array<FormattedCheckResult | (CheckAllEntry & { status: "error" })>;
  summary: CheckAllResult["summary"];
  dataVersion?: string;
  provenance: {
    sources: string[];
    reviewers: string[];
  };
} {
  const allSources = new Set<string>();
  const allReviewers = new Set<string>();

  const formattedResults = result.results.map((entry) => {
    if (entry.status === "error") {
      return entry;
    }
    const formatted = formatCheckResult(entry as CheckResult);
    for (const s of formatted.provenance.sources) {
      allSources.add(s);
    }
    for (const r of formatted.provenance.reviewers) {
      allReviewers.add(r);
    }
    return formatted;
  });

  let currentDataVersion: string | undefined;
  try {
    currentDataVersion = dataStatus().version;
  } catch {
    // fallback
  }

  return {
    results: formattedResults,
    summary: result.summary,
    ...(currentDataVersion ? { dataVersion: currentDataVersion } : {}),
    provenance: {
      sources: Array.from(allSources),
      reviewers: Array.from(allReviewers),
    },
  };
}

export function toolError(error: unknown, remedy?: string): McpToolResult {
  const details = errorDetails(error, remedy);
  return {
    content: [{ type: "text", text: errorText(details) }],
    structuredContent: details,
    isError: true,
  };
}
