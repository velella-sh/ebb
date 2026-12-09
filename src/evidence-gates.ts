// Gate identities and check names are shared by the reader and the offline producer.
export const gateVersion = "ebb-gates@4";
export const authorityTool = "ebb-gates-authority@4";
export const previousGateVersion = "ebb-gates@3";
export const previousAuthorityTool = "ebb-gates-authority@3";

export const commonGates = [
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

export function evidenceGateNames(rule: { deadline?: unknown; "x-release-line-deadlines"?: unknown }) {
  return rule.deadline || Object.keys(rule["x-release-line-deadlines"] ?? {}).length
    ? [...commonGates, "date-on-source" as const]
    : commonGates;
}
