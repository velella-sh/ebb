import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { gateConfidence } from "../../src/confidence.js";
import { validateRegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { MANUAL_AUDIT } from "../importers/adopt.js";
import { verifyManualAudit, type ManualAudit } from "../importers/manual-audit.js";
import { renderPromotion } from "../importers/promote.js";
import { registryRules } from "../rules/rule-cases.js";
import { recordMachineTrail } from "../rule-checks/machine/backfill.js";
import { machineGates, type GateRun } from "../rule-checks/machine/run.js";
import { changedFiles, git } from "../safety/git.js";
import { indexedRule } from "./verify.js";
import { ledger } from "./author.js";

export function transferAudit(audit: ManualAudit & { measuredAt: string }, ids: string[], today: string) {
  const transferred = audit.remaining.filter((row) => ids.includes(row.id));
  const previous = audit.adopted.filter((row) => ids.includes(row.id) && row.importer !== "contrib");
  if (!transferred.length && !previous.length) return audit;
  for (const row of transferred) audit.counts[row.class]--;
  audit.adopted = audit.adopted.filter((row) => !previous.includes(row));
  for (const row of [...transferred, ...previous]) {
    audit.adopted.push({
      ...row,
      draftId: row.id,
      importer: "contrib",
      evidence: "The contribution workflow verified the source and replayed the required gates.",
    });
  }
  audit.remaining = audit.remaining.filter((row) => !ids.includes(row.id));
  audit.at = today;
  audit.measuredAt = today;
  return audit;
}

export function stamp(
  original: string,
  ids: string[],
  today: string,
  rules: RegistryV2Rule[],
  evaluate: (rule: RegistryV2Rule, existing: boolean) => GateRun[],
) {
  const registry = validateRegistryV2(JSON.parse(original));
  for (const [index, item] of registry.rules.entries()) {
    if (!ids.includes(item.id)) continue;
    const rule = indexedRule(rules, item);
    registry.rules[index] = rule;
    Object.assign(rule.provenance, { method: "imported", importer: "contrib", importerVersion: "1" });
    const entries = evaluate(rule, true).map((r) => r.entry);
    if (!entries.length || entries.some((c) => c.result !== "pass")) throw Error("Provenance replay failed");
    recordMachineTrail(rule, entries, today, true);
    rule.confidence = gateConfidence(rule)!;
  }
  return renderPromotion(original, registry, ids);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const sha = process.env.MERGED!;
  const row = ledger().merged.find((r) => r.sha === sha);
  if (!row) throw Error("Missing verified merge");
  const today = new Date(row.at).toISOString().slice(0, 10);
  const rules = await registryRules(".");
  if (row.ids.some((id) => !rules.some((rule) => rule.id === id))) throw Error("Missing contribution rule");
  const evaluate = await machineGates(".", rules, today);
  for (const path of changedFiles(sha + "^", sha)) {
    if (
      !/^registry\/[a-z0-9-]+\.json$/.test(path) ||
      git(["rev-parse", sha + ":" + path]) !== git(["rev-parse", "HEAD:" + path])
    )
      throw Error("Registry moved");
    const original = readFileSync(path, "utf8");
    writeFileSync(path, stamp(original, row.ids, today, rules, evaluate));
  }
  const original = readFileSync(MANUAL_AUDIT, "utf8");
  const audit = transferAudit(JSON.parse(original), row.ids, today);
  verifyManualAudit(
    audit,
    rules.filter((rule) => rule.provenance.method === "manual"),
  );
  const updated = JSON.stringify(audit, null, 2) + "\n";
  if (original !== updated) writeFileSync(MANUAL_AUDIT, updated);
}
