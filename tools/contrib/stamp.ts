import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { gateConfidence } from "../../src/confidence.js";
import { validateRegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { renderPromotion } from "../importers/promote.js";
import { registryRules } from "../rules/rule-cases.js";
import { recordMachineTrail } from "../rule-checks/machine/backfill.js";
import { machineGates, type GateRun } from "../rule-checks/machine/run.js";
import { changedFiles, git } from "../safety/git.js";
import { indexedRule } from "./verify.js";
import { ledger } from "./author.js";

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
}
