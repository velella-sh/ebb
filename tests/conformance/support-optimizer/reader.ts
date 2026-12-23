import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const document = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
for (const field of ["schemaVersion", "status", "complete"]) {
  assert.deepEqual(document[field], expected[field], field);
}
assert.equal(typeof document.reason, "string");
assert.ok(document.reason.length > 0);
assert.equal(document.query.asOf, expected.asOf);
assert.equal(document.query.minDays, expected.minDays);
for (const field of expected.queryFields) assert.ok(field in document.query, `missing query field ${field}`);
for (const field of expected.bestFields) assert.ok(field in document.best, `missing best field ${field}`);
for (const tuple of document.ranked) {
  for (const field of expected.tupleFields) assert.ok(field in tuple, `missing tuple field ${field}`);
}
assert.equal(document.ranked.length, expected.rankedCount);
assert.deepEqual(
  document.ranked.map((tuple: any) => tuple.guaranteedDays),
  expected.rankedDays,
);
assert.equal(document.best.identity, expected.bestIdentity);
assert.equal(document.best.guaranteedDays, expected.bestDays);
assert.equal(document.best.window.start, expected.windowStart);
assert.equal(document.best.window.end, expected.windowEnd);
assert.equal(document.best.limitingComponent.purl, expected.limitingPurl);
assert.equal(document.best.limitingComponent.version, expected.limitingVersion);
assert.equal(document.best.limitingComponent.end, expected.limitingEnd);
assert.deepEqual(
  document.unknown.map((entry: any) => entry.reason),
  expected.unknownReasons,
);
assert.equal(document.unknown[0].version, expected.unknownVersion);
assert.equal(document.conflicts.length, expected.conflictCount);
assert.equal(document.visitedStates, expected.visitedStates);
console.log("ok support-optimizer typescript");
