import { writeRegistry } from "../build/registry-shards.js";
import { readFile } from "node:fs/promises";
import { loadRegistries } from "../sources/check-sources.js";
import { renderPromotion } from "../importers/promote.js";
import { history } from "../precision/report.js";
import { route } from "../precision/route.js";

import { machineGates } from "../rule-checks/machine/run.js";
import { recordMachineTrail } from "../rule-checks/machine/backfill.js";
import { gateVersion } from "../rule-checks/gates.js";

const report = (await history()).at(-1)!;
const ids = new Set(report.groups.flatMap((group) => group.disagreements));
const registries = await loadRegistries("registry");
const evaluate = await machineGates(
  ".",
  registries.flatMap((r) => r.registry.rules),
  report.date,
);
for (const { name, registry } of registries) {
  const changed = registry.rules.filter((rule) => ids.has(rule.id));
  if (!changed.length) continue;
  for (const rule of changed) {
    const entries = evaluate(rule, true).map((result) => result.entry);
    const passed = entries.every((entry) => entry.tool !== gateVersion || entry.result === "pass");
    recordMachineTrail(rule, entries, report.date, passed);
    route(rule, report.date, passed);
  }
  const path = "registry/" + name + ".json";
  writeRegistry(
    path,
    renderPromotion(
      await readFile(path, "utf8"),
      registry,
      changed.map((r) => r.id),
    ),
  );
}
