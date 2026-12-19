import assert from "node:assert/strict";
import { test } from "node:test";
import { groupSizes, packageBudgetErrors } from "../../tools/bench/size.js";

test("size groups partition every unpacked byte and sort largest first", () => {
  const paths = [
    "dist/src/data/ecosystems/npm.js",
    "dist/src/index.js",
    "registry/npm.json",
    "registry/tables/predictions.json",
    "schemas/registry.v2.schema.json",
    "conformance/vectors/matching.json",
    "package.json",
  ];
  assert.deepEqual(groupSizes(paths.map((path, size) => ({ path, size: size + 1 }))), [
    ["other", 7],
    ["conformance", 6],
    ["schemas", 5],
    ["registry/tables", 4],
    ["registry/*.json", 3],
    ["other dist/src", 2],
    ["dist/src/data", 1],
  ]);
});

test("package budgets reject independently oversized packed and unpacked packages", () => {
  const budgets = { packed: 10, unpacked: 100 };
  assert.deepEqual(packageBudgetErrors({ size: 9, unpackedSize: 99 }, budgets), []);
  assert.deepEqual(packageBudgetErrors({ size: 10, unpackedSize: 100 }, budgets), []);
  assert.deepEqual(packageBudgetErrors({ size: 11, unpackedSize: 99 }, budgets), [
    "Packed size (11 bytes) exceeds budget of 10 bytes",
  ]);
  assert.deepEqual(packageBudgetErrors({ size: 9, unpackedSize: 101 }, budgets), [
    "Unpacked size (101 bytes) exceeds budget of 100 bytes",
  ]);
});
