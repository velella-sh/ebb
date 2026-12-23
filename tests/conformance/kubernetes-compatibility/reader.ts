import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const doc = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
for (const field of ["schemaVersion", "status", "reason", "acceptedRowIds", "rejectedRowIds"])
  assert.deepEqual(doc[field], expected[field], field);
assert.equal(doc.candidates.length, expected.candidateCount);
assert.deepEqual(
  doc.candidates[0].constraints.map((c: any) => c.status),
  expected.constraintStatuses,
);
assert.deepEqual(
  doc.intersections.map((entry: any) => entry.status),
  expected.intersectionStatuses,
);
assert.equal(doc.apiServerSkew.status, expected.skewStatus);
assert.equal(doc.candidates[0].source.url, expected.sourceUrl);
console.log("ok kubernetes-compatibility typescript");
