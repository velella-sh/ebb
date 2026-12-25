import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { METRIC, rollingSupportCoverage } from "../../tools/coverage/rolling-support-policies.js";

test("declared SECURITY.md lines answer none of the rolling policy products", async () => {
  const registry = JSON.parse(await readFile("registry/npm.json", "utf8"));
  const recorded = JSON.parse(await readFile(METRIC, "utf8"));
  const current = rollingSupportCoverage(registry.rules);
  assert.deepEqual(recorded.declared.overlap, []);
  assert.deepEqual(current.declared.overlap, []);
  // Line counts grow with each run, so only the product set is pinned.
  assert.deepEqual(
    recorded.items.map((item: { product: string }) => item.product),
    current.items.map(({ product }) => product),
  );
});
