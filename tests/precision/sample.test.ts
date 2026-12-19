import { test } from "node:test";
import assert from "node:assert/strict";
import { sample, interval } from "../../tools/precision/sample.js";
import { registryRules } from "../../tools/rules/rule-cases.js";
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

test("outside submissions have an independent cohort even before the first merge", () => {
  assert.deepEqual(sample([], "week"), [{ importer: "contrib", population: 0, rules: [] }]);
  const groups = sample(
    [
      { id: "a", provenance: { importer: "contrib" } },
      { id: "b", provenance: { importer: "go-2" } },
    ] as Awaited<ReturnType<typeof registryRules>>,
    "week",
  );
  assert.deepEqual(
    groups.map((g) => [g.importer, g.rules.map((r) => r.id)]),
    [
      ["contrib", ["a"]],
      ["go-2", ["b"]],
    ],
  );
});
