import { writeRegistry } from "../../build/registry-shards.js";
import { metric } from "../../metrics/header.js";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { confidenceOf, gateConfidence, type RuleConfidence } from "../../../src/confidence.js";
import { isIsoDate, type RegistryV2Rule } from "../../../src/registry.js";
import { loadRegistries } from "../../sources/check-sources.js";
import { gateVersion, type GateEntry } from "../gates.js";
import { ruleKind } from "./claim.js";
import { machineGates } from "./run.js";

export async function writeMachineTrails(
  root: string,
  options: {
    today: string;
    ids?: readonly string[];
    write?: boolean;
    baseline?: boolean;
    migrateConfidence?: boolean;
    existingIds?: ReadonlySet<string>;
  },
) {
  const { today, ids, write, baseline, migrateConfidence, existingIds } = options;
  if (!isIsoDate(today)) throw new Error("Provide a UTC day in YYYY-MM-DD.");
  if (baseline && ids?.length) throw new Error("The baseline must cover every rule.");
  const registries = await loadRegistries(join(root, "registry"));
  const rules = registries.flatMap(({ registry }) => registry.rules);
  if (ids?.some((id) => !rules.some((rule) => rule.id === id))) throw new Error("A requested rule ID is missing.");
  const run = await machineGates(root, rules, today);
  const gates = new Map<string, Record<GateEntry["result"], number>>();
  const registryCounts: Record<
    string,
    { rules: number; passed: number; blocked: number; gates: Record<string, Record<GateEntry["result"], number>> }
  > = {};
  const failures: Record<string, Record<string, string>> = {};
  const locations: Record<string, string> = {};
  const changed: string[] = [];
  const count = (): Record<RuleConfidence, number> => ({ confirmed: 0, likely: 0, tentative: 0 });
  const confidence = { before: count(), after: count(), registryFlagsLikelyToConfirmed: 0 };
  for (const { name, registry } of registries) {
    const counts = {
      rules: 0,
      passed: 0,
      blocked: 0,
      gates: {} as Record<string, Record<GateEntry["result"], number>>,
    };
    let dirty = false;
    for (const rule of registry.rules) {
      if (ids?.length && !ids.includes(rule.id)) continue;
      const outcomes = run(rule, baseline || (existingIds?.has(rule.id) ?? false));
      const required = outcomes.filter(({ entry }) => entry.tool === gateVersion);
      const passed = required.every(({ entry }) => entry.result === "pass");
      counts.rules++;
      counts[passed ? "passed" : "blocked"]++;
      for (const { entry, reason, location } of required) {
        const total = gates.get(entry.check) ?? { pass: 0, fail: 0, skipped: 0 };
        total[entry.result]++;
        gates.set(entry.check, total);
        (counts.gates[entry.check] ??= { pass: 0, fail: 0, skipped: 0 })[entry.result]++;
        if (entry.result !== "pass") (failures[rule.id] ??= {})[entry.check] = reason!;
        if (location) locations[rule.id] = location;
      }
      const before = JSON.stringify(rule);
      const previousConfidence = confidenceOf(rule);
      recordMachineTrail(
        rule,
        outcomes.map(({ entry }) => entry),
        today,
        passed,
        !migrateConfidence,
      );
      if (migrateConfidence) {
        const derived = gateConfidence(rule)!;
        // A failed replay does not replace the historical confidence statement.
        // Consumers of the recorded gate results can still derive tentative.
        if (passed) rule.confidence = derived;
        confidence.before[previousConfidence]++;
        confidence.after[derived]++;
        if (previousConfidence === "likely" && derived === "confirmed" && ruleKind(rule, []) === "registry-flag")
          confidence.registryFlagsLikelyToConfirmed++;
      } else if (passed) {
        rule.confidence = gateConfidence(rule)!;
      }
      dirty ||= before !== JSON.stringify(rule);
    }
    registryCounts[name] = counts;
    if (!dirty) continue;
    const path = `registry/${name}.json`;
    changed.push(path);
    if (write) {
      const content = JSON.stringify(registry, null, 2).replace(
        /\{\n\s+"check": "[^"]+",\n\s+"result": "[^"]+",\n\s+"at": "[^"]+",\n\s+"tool": "ebb-gates(?:-authority)?@[^"]+"\n\s+\}/g,
        (entry) => entry.replace(/\n\s*/g, " "),
      );
      writeRegistry(join(root, path), `${content}\n`);
    }
  }
  const summary = {
    tool: gateVersion,
    at: today,
    registries: registryCounts,
    gates: Object.fromEntries(gates),
    locations,
  };
  if (baseline && write) {
    const path = join(root, "metrics", "gates");
    await mkdir(path, { recursive: true });
    await writeFile(join(path, "baseline.json"), `${JSON.stringify(metric(summary), null, 2)}\n`);
    await writeFile(join(path, "failures.json"), `${JSON.stringify(metric(failures), null, 2)}\n`);
  }
  if (migrateConfidence && write) {
    const path = join(root, "metrics", "confidence");
    await mkdir(path, { recursive: true });
    await writeFile(
      join(path, "before-after.json"),
      `${JSON.stringify(metric({ at: today, tool: gateVersion, ...confidence }), null, 2)}\n`,
    );
  }
  return { changed, summary, failures };
}

export function recordMachineTrail(
  rule: RegistryV2Rule,
  entries: readonly GateEntry[],
  today: string,
  passed: boolean,
  updateSourceAccess = true,
) {
  const { provenance } = rule;
  const previous = (provenance.checks ?? []).filter(
    ({ tool, check }) =>
      !tool.startsWith("ebb-gates@") &&
      !tool.startsWith("ebb-gates-authority@") &&
      (!passed || !updateSourceAccess || check === "second-source" || check === "vendor-drift"),
  );
  provenance.checks = [...previous, ...entries];
  if (passed) {
    provenance.reviewer = gateVersion;
    provenance.reviewedAt = today;
    if (updateSourceAccess) for (const source of rule.sources) source.accessedAt = today;
  }
}
