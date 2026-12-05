import type { RuleCheck } from "./index.js";

const checkDeadline: RuleCheck = ({ file, rule, before }) => {
  if (before === rule || rule.deadline || rule.noDeadline) return {};
  const record = {
    file,
    line: 1,
    ruleId: rule.id,
    message: "Rule lacks a deadline or explicit noDeadline",
    hint: "Record the vendor date, or cite the evidence for noDeadline.",
  };
  return before === undefined ? { issues: [record] } : { warnings: [record] };
};

export default checkDeadline;
