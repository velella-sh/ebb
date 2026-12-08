import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { loadRegistries } from "../check-sources.js";
import { allowedConfidence } from "../rule-checks/confidence.js";
import { recordMachineTrail } from "../rule-checks/machine/backfill.js";
import { gateVersion, requiredGates } from "../rule-checks/gates.js";
import { machineGates } from "../rule-checks/machine/run.js";
import { canonicalRule } from "./canonical.js";
import { overlayDraft } from "./diff.js";
import { retainedRule } from "./overlap-policy.js";
import type { DraftRegistry } from "./types.js";

export function passingPromotionTrail(rule: RegistryV2Rule): boolean {
  const { reviewer, reviewedAt, checks = [] } = rule.provenance;
  const entries = checks.filter(({ tool }) => tool === gateVersion);
  const required = requiredGates("registry-flag", rule);
  return (
    reviewer === gateVersion &&
    entries.length === required.length &&
    entries.every(({ result, at, check }, index) => result === "pass" && at === reviewedAt && check === required[index])
  );
}

export async function promoteDrafts(
  root: string,
  registry: RegistryV2,
  drafts: DraftRegistry,
  ids: readonly string[],
  today: string,
  otherRules?: readonly RegistryV2Rule[],
) {
  const others =
    otherRules ??
    (await loadRegistries(join(root, "registry")))
      .filter(({ registry: entry }) => entry.ecosystem !== registry.ecosystem)
      .flatMap(({ registry: entry }) => entry.rules);
  const existing = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const proposed = new Map(drafts.rules.map((rule) => [rule.id, rule]));
  const candidates = new Map<string, RegistryV2Rule>();
  const failed: Record<string, Record<string, string>> = {};
  for (const id of ids) {
    const draft = proposed.get(id);
    if (!draft) throw new Error(`Missing promotion candidate: ${id}`);
    const current = existing.get(id);
    const retained = retainedRule(draft, [...others, ...existing.values()]);
    if (retained) {
      failed[id] = { [retained === id ? "ownership" : "no-duplicate"]: `Retain registry rule ${retained}` };
      continue;
    }
    const candidate = overlayDraft(current, draft);
    candidate.provenance.importer = drafts.importer;
    candidate.provenance.method = "imported";
    candidates.set(id, candidate);
  }

  // Re-evaluate the surviving batch if a failed amendment restored its previous
  // rule. All recorded outcomes must match the registry CI will actually see.
  while (candidates.size) {
    const rules = [...others, ...new Map([...existing, ...candidates]).values()];
    const evaluate = await machineGates(root, rules, today);
    for (const [id, rule] of candidates) {
      const outcomes = evaluate(rule, existing.has(id));
      const problems = outcomes.filter(({ entry }) => entry.result !== "pass");
      if (problems.length) {
        failed[id] = Object.fromEntries(problems.map(({ entry, reason }) => [entry.check, reason!]));
      } else {
        recordMachineTrail(
          rule,
          outcomes.map(({ entry }) => entry),
          today,
          true,
        );
        const { level, missing } = allowedConfidence(rule);
        rule.confidence = level;
        if (missing.length) rule.confidenceNote = missing.join("; ");
        else delete rule.confidenceNote;
      }
    }
    const rejected = [...candidates.keys()].filter((id) => Object.hasOwn(failed, id));
    if (rejected.length === 0) break;
    for (const id of rejected) candidates.delete(id);
  }

  const rules = registry.rules.map((rule) => candidates.get(rule.id) ?? rule);
  rules.push(...[...candidates.values()].filter(({ id }) => !existing.has(id)));
  const promoted = [...candidates.keys()];
  return {
    registry: { ...registry, rules: rules.map((rule) => (candidates.has(rule.id) ? canonicalRule(rule) : rule)) },
    promoted,
    failed,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [importer, stateDir, run, attempt] = process.argv.slice(2);
  if (!importer || !stateDir || !run || !attempt)
    throw new Error("Usage: promote <importer> <state directory> <run> <attempt>");
  const { makePlan } = await import("../safety/importer.js");
  await makePlan(importer, stateDir, run, attempt);
}
