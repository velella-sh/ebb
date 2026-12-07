import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isIsoDate, type RegistryV2Rule } from "../../../src/registry.js";
import { loadRegistries } from "../../check-sources.js";
import { gateVersion, type GateEntry } from "../gates.js";
import { machineGates } from "./run.js";

export async function writeMachineTrails(
  root: string,
  options: {
    today: string;
    ids?: readonly string[];
    write?: boolean;
    baseline?: boolean;
    existingIds?: ReadonlySet<string>;
  },
) {
  const { today, ids, write, baseline, existingIds } = options;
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
      const passed = outcomes.every(({ entry }) => entry.result === "pass");
      counts.rules++;
      counts[passed ? "passed" : "blocked"]++;
      for (const { entry, reason, location } of outcomes) {
        const total = gates.get(entry.check) ?? { pass: 0, fail: 0, skipped: 0 };
        total[entry.result]++;
        gates.set(entry.check, total);
        (counts.gates[entry.check] ??= { pass: 0, fail: 0, skipped: 0 })[entry.result]++;
        if (entry.result !== "pass") (failures[rule.id] ??= {})[entry.check] = reason!;
        if (location) locations[rule.id] = location;
      }
      const before = JSON.stringify(rule);
      recordMachineTrail(
        rule,
        outcomes.map(({ entry }) => entry),
        today,
        passed,
      );
      dirty ||= before !== JSON.stringify(rule);
    }
    registryCounts[name] = counts;
    if (!dirty) continue;
    const path = `registry/${name}.json`;
    changed.push(path);
    if (write) {
      const content = JSON.stringify(registry, null, 2).replace(
        /\{\n\s+"check": "[^"]+",\n\s+"result": "[^"]+",\n\s+"at": "[^"]+",\n\s+"tool": "ebb-gates@[^"]+"\n\s+\}/g,
        (entry) => entry.replace(/\n\s*/g, " "),
      );
      await writeFile(join(root, path), `${content}\n`);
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
    await writeFile(join(path, "baseline.json"), `${JSON.stringify(summary, null, 2)}\n`);
    await writeFile(join(path, "failures.json"), `${JSON.stringify(failures, null, 2)}\n`);
  }
  return { changed, summary, failures };
}

export function recordMachineTrail(
  rule: RegistryV2Rule,
  entries: readonly GateEntry[],
  today: string,
  passed: boolean,
) {
  const { provenance } = rule;
  const previous = (provenance.checks ?? []).filter(
    ({ tool, check }) =>
      !tool.startsWith("ebb-gates@") && (!passed || check === "second-source" || check === "vendor-drift"),
  );
  provenance.checks = [...previous, ...entries];
  if (passed) {
    provenance.reviewer = gateVersion;
    provenance.reviewedAt = today;
    for (const source of rule.sources) source.accessedAt = today;
  }
}
