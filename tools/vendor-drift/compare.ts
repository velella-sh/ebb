import type { RegistryV2Rule } from "../../src/registry.js";
import { type Extraction, extract } from "./extract.js";
import type { Locator, Target } from "./locator.js";

export interface Drift {
  target: Target;
  previous: string | null;
  observed: string;
  evidence: string;
  dayPrecision: boolean;
}

export function compare(
  content: string,
  locators: readonly Locator[],
  rules: ReadonlyMap<string, RegistryV2Rule>,
  policies?: ReadonlyMap<string, string>,
): { drift: Drift[]; errors: Extract<Extraction, { error: string }>[] } {
  const drift: Drift[] = [];
  const errors: Extract<Extraction, { error: string }>[] = [];
  for (const locator of locators) {
    for (const result of extract(
      content,
      locator,
      locator.kind === "text-near" && locator.policySource ? policies?.get(locator.policySource) : undefined,
    )) {
      if ("error" in result) {
        errors.push(result);
        continue;
      }
      const { target, date } = result;
      const rule = rules.get(target.ruleId);
      if (!rule) throw new Error(`Unknown rule ${target.ruleId}`);
      const expected =
        target.releaseLine === undefined
          ? (rule.endOfLifeMonth ?? rule.deadline)
          : rule.releaseLineDeadlines?.[target.releaseLine];
      const previous = typeof expected === "string" ? expected : null;
      if (previous?.slice(0, date.iso.length) === date.iso) continue;
      drift.push({ target, previous, observed: date.iso, evidence: date.text, dayPrecision: date.precision === "day" });
    }
  }
  return { drift, errors };
}
