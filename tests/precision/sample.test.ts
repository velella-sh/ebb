import { test } from "node:test";
import assert from "node:assert/strict";
import { sample, interval } from "../../tools/precision/sample.js";
import { registryRules } from "../../tools/rule-cases.js";
test("95% +/-10pp, census of small groups, independent of input order", async () => {
  const rules = await registryRules(".");
  const a = sample(rules, "seed");
  assert.deepEqual(a, sample(rules.reverse(), "seed"));
  assert.ok(a.some((g) => g.importer === "manual"));
  for (const g of a) assert.equal(g.rules.length, Math.min(97, g.population));
  assert.notDeepEqual(
    a.find((g) => g.importer === "manual"),
    sample(rules, "other").find((g) => g.importer === "manual"),
  );
  assert.ok(interval(48, 97)[1]! < 0.6);
});
