import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { RegistryV2Rule } from "../src/registry.js";
import { loadUsageLists, MIGRATION_RANKING, rankRules } from "../tools/rules/migration-ranking.js";
import { loadRegistries } from "../tools/sources/check-sources.js";

test("ranks unguided rules by their package's position in each usage list", () => {
  const rule = (id: string, purl: string, migration?: object) => ({ id, purl, migration }) as RegistryV2Rule;
  const rules = [
    rule("b", "pkg:maven/junit/junit"),
    rule("a", "pkg:npm/%40scope/Second"),
    rule("guided", "pkg:npm/first", {}),
    rule("unused", "pkg:npm/unlisted"),
  ];
  assert.deepEqual(rankRules(rules, { npm: ["first", "@scope/second"], maven: ["junit:junit"] }), [
    { rank: 1, type: "maven", id: "b" },
    { rank: 2, type: "npm", id: "a" },
  ]);
});

test("every ranked target has guidance and the list reproduces from the committed selections", async () => {
  const { items } = JSON.parse(await readFile(MIGRATION_RANKING, "utf8")) as { items: { id: string }[] };
  assert.equal(items.length, 50);
  const targets = new Set(items.map((item) => item.id));
  const rules = (await loadRegistries("registry")).flatMap(({ registry }) => registry.rules);
  const found = rules.filter((rule) => targets.has(rule.id));
  assert.equal(found.length, targets.size);
  assert.deepEqual(
    found.filter((rule) => !rule.migration).map((rule) => rule.id),
    [],
  );
  // Ranking only the targets, without their guidance, must give back the committed order.
  const unguided = found.map(({ migration, ...rule }) => rule);
  assert.deepEqual(rankRules(unguided, await loadUsageLists(".")), items);
});
