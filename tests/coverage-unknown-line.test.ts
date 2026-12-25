import assert from "node:assert/strict";
import { test } from "node:test";
import { readBaseline, runUnknownLineCohort } from "../tools/coverage/unknown-line.js";

test("the unknown-line cohort reports no ok answers after the verdict", () => {
  const result = runUnknownLineCohort();
  assert.ok(result.cohort > 0);
  assert.equal(result.ok, 0);
  assert.ok((result.statuses["no-data"] ?? 0) > 0);
});

test("the committed baseline records the published older-version gap", () => {
  const baseline = readBaseline();
  assert.equal(baseline.schemaVersion, "ebb.metrics.v1");
  assert.equal(baseline.packageVersion, "0.3.0");
  assert.ok(baseline.cohort > 0);
  assert.ok(baseline.ok > 0);
  assert.equal(baseline.ok, baseline.statuses.ok);
});
