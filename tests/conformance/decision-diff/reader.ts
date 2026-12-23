import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type Evaluation = { outcome: string; deadline: string | null };
type Header = { schemaVersion: string; effect: string; interaction: boolean; reasons: string[] };
type Document = Header & { query: { purl: string }; evaluations: Record<string, Evaluation> };
type Expected = Header & { purl: string; evaluations: string[] };

const here = dirname(fileURLToPath(import.meta.url));
const document: Document = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected: Expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
for (const field of ["schemaVersion", "effect", "interaction", "reasons"] as const) {
  assert.deepEqual(document[field], expected[field], field);
}
assert.equal(document.query.purl, expected.purl);
assert.deepEqual(
  Object.entries(document.evaluations).map(([name, e]) => `${name} ${e.outcome} ${e.deadline}`),
  expected.evaluations,
);
console.log("ok decision-diff typescript");
