import { isIsoDate } from "../../src/registry.js";

import type { RuleCheck } from "./index.js";

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function isRecordedReviewer(value: unknown): boolean {
  return (
    typeof value === "string" && value.trim().length > 0 && !/^(?:unreviewed|pending-review)$/iu.test(value.trim())
  );
}

const trail: RuleCheck = ({ file, rule, before }) => {
  const issues: { file: string; line: number; ruleId: string; message: string; hint: string }[] = [];
  if (before) return { issues };
  const prov = record(rule.provenance);
  const checks = Array.isArray(prov.checks) ? prov.checks.map(record) : [];
  const reviewers = Array.isArray(prov.reviewers) ? prov.reviewers : [];
  const report = (message: string) =>
    issues.push({
      file,
      line: 1,
      ruleId: rule.id,
      message,
      hint: "Record the check that ran and the reviewer who verified the rule.",
    });

  if (!reviewers.some(isRecordedReviewer)) report("A new rule needs a reviewer in provenance.reviewers");
  const required = ["schema", "source-reachable", "archive-verified"];
  if (!rule.noDeadline) required.push("date-on-source");
  const reviewedAt = prov.reviewedAt;
  for (const name of required) {
    if (
      !isIsoDate(reviewedAt) ||
      !checks.some(({ check, result, at }) => check === name && result === "pass" && isIsoDate(at) && at >= reviewedAt)
    )
      report(`A new rule needs a passing ${name} check on or after reviewedAt`);
  }
  return { issues };
};

export default trail;
