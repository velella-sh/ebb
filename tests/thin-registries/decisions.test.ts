import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";

import { registryRules } from "../../tools/rules/rule-cases.js";

test("each thin registry has one dated vendor scope decision", async () => {
  const page = await readFile("records/decisions/thin-registries.md", "utf8");
  const rows = new Map<string, { rules: number; purls: number }>();
  for (const match of page.matchAll(
    /^\| `([\w-]+)` \| (\d+) \| (\d+) \| (?:complete|merge|retire) \| .+ \| .*https:\/\/.+ \| \d{4}-\d{2}-\d{2} \|$/gmu,
  )) {
    const [, name, rules, purls] = match;
    assert.ok(name);
    assert.ok(!rows.has(name), `duplicate decision row for ${name}`);
    rows.set(name, { rules: Number(rules), purls: Number(purls) });
  }
  assert.equal(rows.size, 10);

  const rules = await registryRules(process.cwd());
  const registryNames = (await readdir("registry")).filter((name) => name.endsWith(".json"));
  for (const file of registryNames) {
    const name = file.slice(0, -5);
    const data = JSON.parse(await readFile(`registry/${file}`, "utf8")) as { schemaVersion?: string };
    if (data.schemaVersion !== "ebb.registry.v2") continue;
    const entries = rules.filter((rule) => rule.ecosystem === name);
    if (entries.length > 0 && entries.length <= 8) assert.ok(rows.has(name), `missing scope decision for ${name}`);
    const row = rows.get(name);
    if (row !== undefined) assert.ok(row.purls <= row.rules && row.rules <= 8, `invalid baseline for ${name}`);
  }
});
