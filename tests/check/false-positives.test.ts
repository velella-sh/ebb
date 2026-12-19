import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../../src/index.js";
import { measure } from "./false-positive-corpus.js";

test("public canary preserves intended rules and rejects false positives across all four categories", () => {
  assert.deepEqual(measure(check), { negatives: 12, positives: 36, failures: [] });
});
