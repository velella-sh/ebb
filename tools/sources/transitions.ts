import type { RegistryV2Rule } from "../../src/registry.js";

/** Alternatives require a passing replay of the exact event and announced date. */
export const transitionEvents = ["end-of-life", "end-of-support", "deprecated", "removed"] as const;

/** A deadline is inclusive. Preserve rule identity and the announced date. */
export function timeTransition(rule: RegistryV2Rule, today: string): RegistryV2Rule | undefined {
  if (rule.event !== "scheduled-end-of-life" || !rule.deadline || rule.deadline >= today) return;
  return { ...structuredClone(rule), event: transitionEvents[0] };
}
