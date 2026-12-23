import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const read = (name: any) => JSON.parse(readFileSync(join(here, name), "utf8"));
const doc = read("positive.json");
const expected = read("expected.json");
for (const field of ["schemaVersion", "status", "reason"]) assert.equal(doc[field], expected[field], field);
assert.equal(doc.requirement.cuda, expected.requiredCuda);
assert.equal(doc.driver.minimum, expected.driverMinimum);
assert.deepEqual(
  doc.evidence.map((entry: any) => entry.source.url),
  expected.sourceUrls,
);
console.log("ok gpu-compatibility typescript");
