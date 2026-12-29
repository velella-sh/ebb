import type { RuntimeSupport } from "../data-update/runtime-support.js";
import type { SupportStatement } from "../support-statement.js";
import type { RegistryV2Rule } from "../registry.js";
import type { DataLoader } from "../data/loader.js";

import type { UnmaintainedPackage } from "../data-update/unmaintained.js";

type VerdictReader = (ecosystem: string) =>
  | {
      rules: readonly RegistryV2Rule[];
      unmaintained?: readonly UnmaintainedPackage[];
      runtimeSupport?: readonly RuntimeSupport[];
      supportStatements?: readonly SupportStatement[];
    }
  | undefined;

// Only bundled Node loaders register this fast path. Application loaders and signed data
// continue through the public DataLoader contract and full registry validation.
export const verdictReaders = new WeakMap<DataLoader, VerdictReader>();
export const ruleEvidence = new WeakMap<RegistryV2Rule, () => RegistryV2Rule>();

export function fullRule(rule: RegistryV2Rule): RegistryV2Rule {
  return ruleEvidence.get(rule)?.() ?? rule;
}
