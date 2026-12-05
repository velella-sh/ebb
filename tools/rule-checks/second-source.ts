import type { RuleLintIssue } from "../../src/rule-lint.js";
import { isDeepStrictEqual } from "node:util";
import { evidenceCoverage, singleSourceReason } from "../source-independence.js";

interface RuleChange {
  file: string;
  rule: Record<string, unknown> & { id: string };
  before: Record<string, unknown> | undefined;
}

// This default export is discovered by the rule-check runner.
export default function checkSecondSource({ file, rule, before }: RuleChange) {
  if (before && isDeepStrictEqual(rule, before)) return {};
  const { independent } = evidenceCoverage(rule.sources);
  const reason = singleSourceReason(rule.singleSource);
  const finding: RuleLintIssue = {
    file,
    line: 1,
    ruleId: rule.id,
    message: "Rule needs two independent official sources or a singleSource reason",
    hint: "Cite a second official document or record why none could be verified.",
  };
  if (independent >= 2) {
    return rule.singleSource === undefined
      ? {}
      : {
          issues: [
            {
              ...finding,
              message: "singleSource conflicts with two independent official sources",
              hint: "Remove the singleSource exception.",
            },
          ],
        };
  }
  if (reason) return {};
  return before ? { warnings: [finding] } : { issues: [finding] };
}
