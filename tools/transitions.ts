import type { RegistryV2Rule } from "../src/registry.js";

/** A deadline is inclusive. Preserve rule identity and the announced date. */
export function timeTransition(rule: RegistryV2Rule, today: string): RegistryV2Rule | undefined {
  if (rule.event !== "scheduled-end-of-life" || !rule.deadline || rule.deadline >= today) return;
  return { ...structuredClone(rule), event: "end-of-life" };
}
