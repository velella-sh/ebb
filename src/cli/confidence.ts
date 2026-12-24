import type { CheckResult } from "../check.js";
import { statusFromMatches } from "../check-core.js";
import type { CheckAllResult } from "../check-all.js";

const CONFIDENCE_RANKS: Record<string, number> = {
  tentative: 1,
  likely: 2,
  confirmed: 3,
};

export function filterResultByMinConfidence(result: CheckResult, minConfidence?: string): CheckResult {
  // Nothing to filter: keep `no-data` instead of turning it into `ok`.
  if (!minConfidence || result.matches.length === 0) return result;
  const minRank = CONFIDENCE_RANKS[minConfidence.toLowerCase()] ?? 1;
  const filteredMatches = result.matches.filter((m) => (CONFIDENCE_RANKS[m.confidence ?? "likely"] ?? 1) >= minRank);
  if (filteredMatches.length === 0) {
    return {
      ...result,
      status: "ok",
      matches: [],
    };
  }
  return {
    ...result,
    status: statusFromMatches(filteredMatches),
    matches: filteredMatches,
  };
}

export function filterCheckAllByMinConfidence(outcome: CheckAllResult, minConfidence?: string): CheckAllResult {
  if (!minConfidence) return outcome;
  const byStatus: Record<string, number> = {
    ok: 0,
    deprecated: 0,
    unsupported: 0,
    "end-of-life": 0,
    removed: 0,
    scheduled: 0,
    "no-data": 0,
  };
  const byEvent: Record<string, number> = {
    deprecated: 0,
    unsupported: 0,
    "end-of-life": 0,
    removed: 0,
    scheduled: 0,
  };

  const results = outcome.results.map((entry) => {
    if ("status" in entry && entry.status === "error") return entry;
    const checkRes = filterResultByMinConfidence(entry as CheckResult, minConfidence);
    if (checkRes.status === "ok") {
      byStatus.ok = (byStatus.ok ?? 0) + 1;
    } else {
      byStatus[checkRes.status] = (byStatus[checkRes.status] ?? 0) + 1;
      for (const m of checkRes.matches) {
        byEvent[m.event] = (byEvent[m.event] ?? 0) + 1;
      }
    }
    return checkRes;
  });

  return {
    results,
    summary: {
      total: outcome.summary.total,
      byStatus: byStatus as CheckAllResult["summary"]["byStatus"],
      byEvent: byEvent as CheckAllResult["summary"]["byEvent"],
      errors: outcome.summary.errors,
    },
  };
}
