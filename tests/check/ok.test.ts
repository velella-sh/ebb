import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../../src/check.js";
import { RESULT_SCHEMA_VERSION } from "../../src/result.js";

/** Fixed calendar day so daysLeft stays clock-free in tests. */
const AS_OF = "2026-04-01";

test("an unknown package is no-data with an empty match list", () => {
  const result = check("pkg:npm/this-package-is-not-in-ebb", "1.2.3", AS_OF);
  assert.deepEqual(result, {
    schemaVersion: RESULT_SCHEMA_VERSION,
    status: "no-data",
    matches: [],
    version: "1.2.3",
    asOf: AS_OF,
    coverage: "none",
  });
});

test("a known package with a safe version is ok with an empty match list", () => {
  // Node.js 28 has no bundled rule yet, so every version stays unmatched.
  const result = check("pkg:generic/nodejs", "28.0.0", AS_OF);
  assert.deepEqual(result, {
    schemaVersion: RESULT_SCHEMA_VERSION,
    status: "ok",
    matches: [],
    version: "28.0.0",
    asOf: AS_OF,
  });
});
