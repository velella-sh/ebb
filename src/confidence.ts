import { authorityTool, evidenceGateNames, gateVersion, previousGateVersions } from "./evidence-gates.js";
import type { EvidenceSource } from "./domain.js";
import type { RegistryV2Rule } from "./registry.js";

/**
 * Three confidence tiers indicating how far a rule and its deadline can be trusted.
 * - confirmed: required gates passed and established the claim on authoritative evidence.
 * - likely: required gates passed and established the claim only on secondary evidence.
 * - tentative: evidence inferred or the recorded gates do not establish the claim.
 */
export type RuleConfidence = "confirmed" | "likely" | "tentative";

export const CONFIDENCE_LEVELS: readonly RuleConfidence[] = ["confirmed", "likely", "tentative"] as const;

const SECONDARY_AGGREGATOR_DOMAINS = new Set(["endoflife.date", "wikipedia.org", "repology.org", "wikidata.org"]);

/**
 * Checks whether an evidence source is from an authoritative primary/upstream publisher
 * rather than a third-party aggregator. Does not perform network requests.
 */
export function isOfficialSource(source: EvidenceSource | { url: string } | string): boolean {
  const urlStr = typeof source === "string" ? source : source?.url;
  if (!urlStr || typeof urlStr !== "string") return false;
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    for (const domain of SECONDARY_AGGREGATOR_DOMAINS) {
      if (host === domain || host.endsWith(`.${domain}`)) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

type ConfidenceInput = Partial<RegistryV2Rule> | Record<string, unknown>;

/** Derive a level from one machine run, without borrowing passes from older runs. */
export function gateConfidence(rule: ConfidenceInput): RuleConfidence | undefined {
  const provenance = rule.provenance as Partial<RegistryV2Rule["provenance"]> | undefined;
  const checks = Array.isArray(provenance?.checks) ? provenance.checks : [];
  if (checks.some((c) => c.tool === "ebb-precision@1" && c.result === "fail")) return "tentative";
  const tool = [gateVersion, ...previousGateVersions].find((version) =>
    checks.some((entry) => entry?.tool === version),
  );
  if (!tool) return undefined;
  const authorityForRun =
    tool === gateVersion ||
    tool === "ebb-gates@38" ||
    tool === "ebb-gates@37" ||
    tool === "ebb-gates@36" ||
    tool === "ebb-gates@35" ||
    tool === "ebb-gates@34" ||
    tool === "ebb-gates@31" ||
    tool === "ebb-gates@30" ||
    tool === "ebb-gates@29" ||
    tool === "ebb-gates@28" ||
    tool === "ebb-gates@27" ||
    tool === "ebb-gates@26" ||
    tool === "ebb-gates@25" ||
    tool === "ebb-gates@24" ||
    tool === "ebb-gates@23" ||
    tool === "ebb-gates@21" ||
    tool === "ebb-gates@20"
      ? authorityTool
      : tool.replace("@", "-authority@");
  const machine = checks.filter((entry) => entry?.tool === tool);
  if (!machine.length) return undefined;
  const day = machine
    .map(({ at }) => at)
    .sort()
    .at(-1);
  const run = machine.filter(({ at }) => at === day);
  if (
    !evidenceGateNames(rule).every((check) => {
      const results = run.filter((entry) => entry.check === check);
      return results.length === 1 && results[0]?.result === "pass";
    }) ||
    run.some(({ result }) => result === "fail")
  )
    return "tentative";

  const authority = checks.filter(
    (entry) => entry?.tool === authorityForRun && entry.check === "claim-on-source" && entry.at === day,
  );
  if (authority.length !== 1) return "tentative";
  if (authority[0]?.result === "pass") return "confirmed";
  if (authority[0]?.result === "skipped") return "likely";
  return "tentative";
}

/** Determines confidence from the recorded gates, with a fallback for older data. */
export function confidenceOf(rule: Partial<RegistryV2Rule> | Record<string, unknown>): RuleConfidence {
  return (
    gateConfidence(rule) ??
    (rule.confidence === "confirmed" || rule.confidence === "likely" || rule.confidence === "tentative"
      ? rule.confidence
      : "tentative")
  );
}
