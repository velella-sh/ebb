import { readFile, readdir } from "node:fs/promises";
import { loadRegistries } from "../check-sources.js";
import { diffDrafts, loadAcknowledged } from "./diff.js";
import { promoteDrafts } from "./promote.js";
import type { DraftRegistry } from "./types.js";

const [today] = process.argv.slice(2);
if (!today || !/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error("Usage: audit-drafts <YYYY-MM-DD>");
const registries = new Map((await loadRegistries("registry")).map(({ name, registry }) => [name, registry]));
const switches = JSON.parse(await readFile("tools/importers/switches.json", "utf8")) as Record<
  string,
  { status: string }
>;
const acknowledged = await loadAcknowledged();
const files = [];
for (const name of (await readdir("importer-drafts")).sort()) {
  const draft = name.endsWith(".json")
    ? (JSON.parse(await readFile(`importer-drafts/${name}`, "utf8")) as DraftRegistry)
    : undefined;
  if (!Array.isArray(draft?.rules) || !draft.importer) {
    files.push({ name, decision: "retain-non-rule-snapshot" });
    continue;
  }
  if (switches[draft.importer]?.status === "off") {
    files.push({ name, decision: "retain-disabled", importer: draft.importer });
    continue;
  }
  const registry = registries.get(draft.ecosystem);
  if (!registry) {
    files.push({ name, decision: "retain-no-registry", importer: draft.importer, rules: draft.rules.length });
    continue;
  }
  const diff = diffDrafts(draft, registry, acknowledged);
  const ids = [...diff.added, ...diff.changed].map(({ id }) => id);
  const result = await promoteDrafts(
    ".",
    registry,
    draft,
    ids,
    today,
    [...registries.values()].filter((other) => other !== registry).flatMap(({ rules }) => rules),
  );
  const failures = new Map<string, string[]>();
  for (const [id, gates] of Object.entries(result.failed)) {
    for (const gate of Object.keys(gates)) {
      const group = failures.get(gate) ?? [];
      group.push(id);
      failures.set(gate, group);
    }
  }
  files.push({
    name,
    importer: draft.importer,
    rules: draft.rules.length,
    decision: result.promoted.length ? "carry-passing" : "recorded",
    unchanged: diff.unchanged.length,
    historical: diff.acknowledged.length,
    passing: result.promoted,
    failed: Object.fromEntries([...failures].sort(([a], [b]) => a.localeCompare(b))),
    withdrawals: diff.removed.map(({ id }) => id),
  });
}
console.log(JSON.stringify({ date: today, promoted: 0, files }, null, 2));
