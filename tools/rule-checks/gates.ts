import { commonGates, evidenceGateNames } from "../../src/evidence-gates.js";
import type { Provenance, RegistryV2Rule } from "../../src/registry.js";

export { authorityTool, gateVersion } from "../../src/evidence-gates.js";
export type GateEntry = NonNullable<Provenance["checks"]>[number];
export type RuleKind = "registry-flag" | "vendor-page";

export const gateSets = {
  "registry-flag": commonGates,
  "vendor-page": commonGates,
} satisfies Record<RuleKind, readonly GateEntry["check"][]>;

export function requiredGates(
  _kind: RuleKind,
  rule: Pick<RegistryV2Rule, "deadline"> & { "x-release-line-deadlines"?: unknown },
) {
  return evidenceGateNames(rule);
}
