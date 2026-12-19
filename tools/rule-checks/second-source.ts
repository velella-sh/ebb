import { isDeepStrictEqual } from "node:util";
import type { RuleLintIssue } from "../../src/rule-lint.js";
import { evidenceCoverage, singleSourceReason } from "../sources/source-independence.js";
import type { RuleCheck } from "./index.js";

const checkSecondSource = (({ file, rule, before }) => {
  if (before === rule || (before && isDeepStrictEqual(rule, before))) return {};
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
}) satisfies RuleCheck;

export default checkSecondSource;
