import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const document = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
for (const field of ["schemaVersion", "status", "complete", "visitedStates"]) {
  assert.deepEqual(document[field], expected[field], field);
}
assert.equal(document.query.asOf, expected.asOf);
assert.equal(document.paths[0].stepCount, expected.stepCount);
assert.deepEqual(
  document.paths[0].steps.flatMap((step: any) => step.changes.map((c: any) => `${c.purl}@${c.from}>${c.to}`)),
  expected.changes,
);
assert.deepEqual(
  document.blockers.map((blocker: any) => blocker.reason),
  expected.blockerReasons,
);
console.log("ok upgrade-paths typescript");
