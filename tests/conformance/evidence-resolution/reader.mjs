import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const document = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
for (const field of ["schemaVersion", "status", "reason", "sourceIds", "supporting", "opposing", "query"]) {
  assert.deepEqual(document[field], expected[field], field);
}
assert.equal(document.accepted.length, expected.acceptedCount);
assert.equal(document.rejected.length, expected.rejectedCount);
assert.equal(document.unresolved.length, expected.unresolvedCount);
for (const decision of [...document.accepted, ...document.rejected, ...document.unresolved]) {
  for (const field of expected.decisionFields) assert.ok(field in decision, `missing ${field}`);
}
console.log("ok evidence-resolution typescript");
