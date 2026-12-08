import assert from "node:assert/strict";
import { test } from "node:test";
import { readRegistries, syntheticRegistries } from "../bench/fixtures/scale.js";
import { packageBudgetErrors } from "../tools/size.js";
import { readSizeBudget, registryPackageBudgets } from "../tools/size-budget.js";

test("allowances scale by rule kind while the tarball has a hard ceiling", () => {
  const config = readSizeBudget();
  const originals = readRegistries();
  const current = registryPackageBudgets(config, originals);
  const grown = syntheticRegistries(originals, 30_000);
  const limits = registryPackageBudgets(config, grown);
  assert.ok(limits.packed > current.packed && limits.unpacked > current.unpacked);
  assert.deepEqual(limits.ruleErrors, []);
  assert.equal(registryPackageBudgets(config, syntheticRegistries(originals, 100_000)).packed, config.sizeBudget);
  assert.equal(packageBudgetErrors({ size: config.sizeBudget + 1, unpackedSize: 1 }, limits).length, 1);
  const document = originals.get("npm")!;
  const oversized = { ...document.rules[0]!, summary: "x".repeat(150_000) };
  assert.match(
    registryPackageBudgets(config, new Map([["npm", { ...document, rules: [oversized] }]])).ruleErrors[0]!,
    /rule limit/,
  );
});
