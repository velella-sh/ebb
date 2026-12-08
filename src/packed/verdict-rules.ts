import type { RegistryV2Rule } from "../registry.js";
import type { DataLoader } from "../data/loader.js";

type VerdictReader = (ecosystem: string) => readonly RegistryV2Rule[] | undefined;

// Only bundled Node loaders register this fast path. Application loaders and signed data
// continue through the public DataLoader contract and full registry validation.
export const verdictReaders = new WeakMap<DataLoader, VerdictReader>();
export const ruleEvidence = new WeakMap<RegistryV2Rule, () => RegistryV2Rule>();

export function fullRule(rule: RegistryV2Rule): RegistryV2Rule {
  return ruleEvidence.get(rule)?.() ?? rule;
}
