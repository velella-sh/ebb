import { osvLines } from "../data/osv-lines.js";
import type { RegistryV2Rule } from "../registry.js";
import type { ResultMatch } from "../result.js";

/** Bind package observations only to the exact reviewed rule and support window. */
export function unpatchedAfterEol(rule: RegistryV2Rule, asOf?: string): ResultMatch["unpatchedAfterEol"] {
  if (rule.purl !== "pkg:generic/golang" || rule.event !== "end-of-support") return;
  const line = osvLines.find(
    (row) => row.ruleId === rule.id && row.vers === rule.vers && row.deadline === rule.deadline,
  );
  if (!line || (asOf && asOf < line.observedAt)) return;
  return {
    count: line.ids.length,
    observedAt: line.observedAt,
    source: "Go Vulnerability Database via OSV",
    advisories: line.ids.map((id) => ({ id, url: "https://osv.dev/vulnerability/" + id })),
  };
}
