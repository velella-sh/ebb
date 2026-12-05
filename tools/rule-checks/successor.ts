import { lifecycleEvents, type LifecycleEvent } from "../../src/registry.js";
import { hasUnstructuredNamedSuccessor } from "../../src/successor-text.js";
import type { RuleCheck } from "./index.js";

export function needsSuccessor(event: unknown, replacements: unknown, noSuccessor: unknown): boolean {
  return (
    lifecycleEvents.includes(event as LifecycleEvent) &&
    (!Array.isArray(replacements) || replacements.length === 0) &&
    noSuccessor === undefined
  );
}

const checkSuccessor: RuleCheck = ({ file, rule, before }) => {
  if (before === rule || !needsSuccessor(rule.event, rule.replacements, rule.noSuccessor)) return {};
  if (before && hasUnstructuredNamedSuccessor(rule)) return {};
  const issue = {
    file,
    line: 1,
    ruleId: rule.id,
    message: `rule "${rule.id}": requires structured replacements or noSuccessor`,
    hint: "Record the vendor-supported target or cite the vendor evidence that no successor is named.",
  };
  return before === undefined ? { issues: [issue] } : { warnings: [issue] };
};

export default checkSuccessor;
