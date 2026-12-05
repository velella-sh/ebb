// Matches the rule-check loader's change shape. No runtime dependency on the loader.
export default function checkDeadline({
  file,
  rule,
  before,
}: {
  file: string;
  rule: Record<string, unknown> & { id: string };
  before: unknown;
}) {
  if (before === rule || rule.deadline || rule.noDeadline) return {};
  const record = {
    file,
    line: 1,
    ruleId: rule.id,
    message: "Rule lacks a deadline or explicit noDeadline",
    hint: "Record the vendor date, or cite the evidence for noDeadline.",
  };
  return before === undefined ? { issues: [record] } : { warnings: [record] };
}
