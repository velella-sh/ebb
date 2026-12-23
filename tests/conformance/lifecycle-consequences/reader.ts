import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const document = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
assert.equal(document.schemaVersion, expected.schemaVersion);
assert.deepEqual(document.query, expected.query);
assert.equal(document.milestones.length, expected.milestoneCount);
assert.equal(document.operations.length, expected.operationCount);
assert.deepEqual(
  document.milestones.map((m: any) => m.event),
  expected.events,
);
assert.deepEqual(
  document.operations.map((o: any) => o.status),
  expected.statuses,
);
for (const milestone of document.milestones) {
  for (const field of expected.milestoneFields) assert.ok(field in milestone, `missing milestone field ${field}`);
  for (const field of expected.sourceFields) assert.ok(field in milestone.source, `missing source field ${field}`);
}
for (const operation of document.operations) {
  for (const field of expected.operationFields) assert.ok(field in operation, `missing operation field ${field}`);
  assert.ok(Array.isArray(operation.evidence) && operation.evidence.length > 0, "missing operation evidence");
}
assert.ok(!document.milestones.some((m: any) => m.event === "shutdown"));
console.log("ok lifecycle-consequences typescript");
