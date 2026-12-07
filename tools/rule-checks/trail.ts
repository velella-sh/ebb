import { isDeepStrictEqual } from "node:util";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import type { RuleLintIssue } from "../../src/rule-lint.js";
import { gateVersion } from "./gates.js";
import type { RuleChange, RuleCheck } from "./index.js";
import type { GateRun } from "./machine/run.js";

function report(file: string, ruleId: string, message: string): RuleLintIssue {
  return { file, ruleId, line: 1, message, hint: "Record evidence and run tools/review-trail before committing." };
}

function withoutChecks(rule: RegistryV2Rule) {
  const { checks: _checks, ...provenance } = rule.provenance;
  return { ...rule, provenance };
}

export function isAuxiliaryReviewChange(before: RuleChange["before"], rule: RegistryV2Rule): boolean {
  const prior = before as unknown as RegistryV2Rule | undefined;
  if (!prior || !isDeepStrictEqual(withoutChecks(prior), withoutChecks(rule))) return false;
  const entries = (value: RegistryV2Rule) =>
    (value.provenance.checks ?? []).filter(({ tool }) => tool.startsWith("ebb-gates@"));
  return isDeepStrictEqual(entries(prior), entries(rule));
}

export function gateTrailIssues(
  { file, before }: RuleChange,
  rule: RegistryV2Rule,
  evaluated: readonly GateRun[],
): RuleLintIssue[] {
  const issues: RuleLintIssue[] = [];
  const { reviewer, reviewedAt, checks = [] } = rule.provenance;
  const entries = evaluated.map(({ entry }) => entry);
  const recorded = checks.filter(({ tool }) => tool === gateVersion);
  // A legacy backfill may add a failing trail to an unchanged rule. Validate the results before
  // accepting that one-time metadata update. Any change to the claim still requires passing gates.
  const legacy = before as unknown as RegistryV2Rule | undefined;
  const backfill =
    legacy &&
    !legacy.provenance.checks?.some(({ tool }) => tool.startsWith("ebb-gates@")) &&
    isDeepStrictEqual(withoutChecks(legacy), withoutChecks(rule)) &&
    isDeepStrictEqual(
      legacy.provenance.checks ?? [],
      checks.filter(({ tool }) => tool !== gateVersion),
    );
  if (!isDeepStrictEqual(recorded, entries)) {
    issues.push(report(file, rule.id, `Recorded results differ from ${gateVersion} on the checked-in evidence`));
  }
  if (backfill) return issues;
  if (
    reviewer !== gateVersion ||
    entries.some(({ at }) => at !== reviewedAt) ||
    rule.sources.some(({ accessedAt }) => accessedAt !== reviewedAt)
  ) {
    issues.push(
      report(file, rule.id, `Rule needs reviewer ${gateVersion} and matching review and source access dates`),
    );
  }
  for (const { entry, reason } of evaluated) {
    if (entry.result !== "pass") issues.push(report(file, rule.id, `${entry.check}: ${reason}`));
  }
  return issues;
}

const trail: RuleCheck = ({ file, rule, before }) => {
  if (before) return {};
  const provenance = rule.provenance as RegistryV2Rule["provenance"] | undefined;
  if (!provenance || provenance.reviewer !== gateVersion || !isIsoDate(provenance.reviewedAt)) {
    return { issues: [report(file, rule.id, `A new rule needs a review by ${gateVersion}`)] };
  }
  return {};
};

export default trail;
