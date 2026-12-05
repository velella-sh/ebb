import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNumbers, countErrors } from "../../tools/docs-examples/numbers.js";

test("rejects stale checkout totals but accepts date-specific and current counts", () => {
  const text = [
    "830 reviewed rules across 26 registry files.",
    "922 rules, including changes under review.",
    "782 rules were active as of 2026-11-11.",
    "## [0.2.0] - 2026-11-11",
    "- Total Active: 782 rules",
    "## Today",
    "831 rules.",
  ].join("\n");
  assert.deepEqual(countErrors("fixture.md", text, { rules: 924, "reviewed rules": 922, "registry files": 26 }), [
    "fixture.md:1: states 830 reviewed rules, checkout has 922",
    "fixture.md:2: states 922 rules, checkout has 924",
    "fixture.md:7: states 831 rules, checkout has 924",
  ]);
});

test("README, documentation and agent text report current or dated rule counts", () => {
  const errors = checkNumbers(process.cwd());
  assert.deepEqual(errors, [], errors.join("\n"));
});
