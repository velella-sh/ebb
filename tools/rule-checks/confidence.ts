import { gateConfidence } from "../../src/confidence.js";
import { gateVersion } from "./gates.js";
import type { RuleLintIssue } from "../../src/rule-lint.js";
import type { RuleCheck } from "./index.js";

export function confidenceIssues(
  file: string,
  rule: Parameters<typeof gateConfidence>[0] & { id: string },
  requireExplicit: boolean,
): RuleLintIssue[] {
  const issue = (message: string): RuleLintIssue => ({
    file,
    ruleId: rule.id,
    line: 1,
    message,
    hint: "Replay the evidence gates and run confidence-assign.",
  });
  const derived = gateConfidence(rule);
  if (rule.confidence === undefined) {
    return requireExplicit && derived !== "tentative" ? [issue("Explicit confidence is required")] : [];
  }
  const reviewer = (rule.provenance as { reviewer?: string } | undefined)?.reviewer;
  if (derived === "tentative" && reviewer && reviewer !== gateVersion) return [];
  if ((derived !== undefined || requireExplicit) && rule.confidence !== (derived ?? "tentative")) {
    return [issue(`Confidence ${rule.confidence} disagrees with recorded gates (${derived ?? "tentative"})`)];
  }
  return [];
}

const checkConfidence: RuleCheck = ({ file, rule, before }) => ({
  issues: confidenceIssues(file, rule, before === undefined),
});

export default checkConfidence;
