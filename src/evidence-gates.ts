// Gate identities and check names are shared by the reader and the offline producer.
export const gateVersion = "ebb-gates@53";
export const authorityTool = "ebb-gates-authority@15";
export const previousGateVersions = [
  "ebb-gates@52",
  "ebb-gates@51",
  "ebb-gates@50",
  "ebb-gates@49",
  "ebb-gates@48",
  "ebb-gates@47",
  "ebb-gates@46",
  "ebb-gates@45",
  "ebb-gates@44",
  "ebb-gates@43",
  "ebb-gates@42",
  "ebb-gates@41",
  "ebb-gates@40",
  "ebb-gates@39",
  "ebb-gates@38",
  "ebb-gates@37",
  "ebb-gates@36",
  "ebb-gates@35",
  "ebb-gates@34",
  "ebb-gates@33",
  "ebb-gates@32",
  "ebb-gates@31",
  "ebb-gates@30",
  "ebb-gates@29",
  "ebb-gates@28",
  "ebb-gates@27",
  "ebb-gates@26",
  "ebb-gates@25",
  "ebb-gates@24",
  "ebb-gates@23",
  "ebb-gates@22",
  "ebb-gates@21",
  "ebb-gates@20",
  "ebb-gates@19",
  "ebb-gates@18",
  "ebb-gates@17",
  "ebb-gates@16",
  "ebb-gates@15",
  "ebb-gates@14",
  "ebb-gates@13",
  "ebb-gates@12",
  "ebb-gates@11",
  "ebb-gates@10",
  "ebb-gates@9",
  "ebb-gates@8",
  "ebb-gates@7",
  "ebb-gates@6",
  "ebb-gates@5",
  "ebb-gates@4",
  "ebb-gates@3",
] as const;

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

export function evidenceGateNames(rule: { deadline?: unknown; releaseLineDeadlines?: unknown }) {
  return rule.deadline || Object.keys(rule.releaseLineDeadlines ?? {}).length
    ? [...commonGates, "date-on-source" as const]
    : commonGates;
}
