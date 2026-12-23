import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const document = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
for (const field of ["schemaVersion", "effect", "interaction", "reasons"]) {
  assert.deepEqual(document[field], expected[field], field);
}
assert.equal(document.query.purl, expected.purl);
assert.deepEqual(
  Object.entries(document.evaluations).map(([name, e]) => `${name} ${e.outcome} ${e.deadline}`),
  expected.evaluations,
);
console.log("ok decision-diff typescript");
