import type { Provenance, RegistryV2Rule } from "../../src/registry.js";

export const gateVersion = "ebb-gates@1";
export type GateEntry = NonNullable<Provenance["checks"]>[number];
export type RuleKind = "registry-flag" | "vendor-page";

const common = [
  "schema",
  "rule-cases",
  "source-reachable",
  "archive-verified",
  "claim-on-source",
  "purl-canonical",
  "range-sane",
  "no-conflict",
  "no-duplicate",
  "successor-valid",
] as const;

export const gateSets = {
  "registry-flag": common,
  "vendor-page": common,
} satisfies Record<RuleKind, readonly GateEntry["check"][]>;

export function requiredGates(
  kind: RuleKind,
  rule: Pick<RegistryV2Rule, "deadline"> & { "x-release-line-deadlines"?: unknown },
) {
  return rule.deadline || Object.keys(rule["x-release-line-deadlines"] ?? {}).length
    ? [...gateSets[kind], "date-on-source" as const]
    : gateSets[kind];
}
