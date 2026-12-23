import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const document = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
assert.equal(document.schemaVersion, expected.schemaVersion);
assert.deepEqual(document.query, expected.query);
assert.equal(document.documented.status, expected.documentedStatus);
assert.equal(document.declared.status, expected.declaredStatus);
assert.equal(document.documented.row.kind, expected.documentedRowKind);
assert.equal(document.declared.row.kind, expected.declaredRowKind);
assert.equal(document.requirements.length, expected.requirementCount);
assert.deepEqual(document.requirements.map((row: any) => row.kind).sort(), expected.requirementKinds);
for (const row of document.requirements) for (const field of expected.requirementFields) assert.ok(field in row, field);
for (const answer of [document.documented, document.declared]) {
  for (const field of expected.answerFields) assert.ok(field in answer, field);
}
assert.equal(document.unknowns.length, expected.unknowns);
assert.deepEqual([...new Set(document.requirements.map((row: any) => row.source.url))].sort(), expected.sourceUrls);
console.log("ok python-compatibility typescript");
