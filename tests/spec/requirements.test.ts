import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { requirementMap, uncoveredRequirements } from "../../tools/spec/requirements.js";

test("the committed requirement map matches the specification, vectors and tests", () => {
  const committed = JSON.parse(readFileSync("conformance/requirements.json", "utf8"));
  assert.deepEqual(requirementMap(), committed, "Run node dist/tools/spec/requirements.js and commit the updated map");
});

test("an uncovered MUST fails coverage and code examples do not create requirements", (context) => {
  const root = mkdtempSync(join(tmpdir(), "ebb-spec-"));
  context.after(() => rmSync(root, { force: true, recursive: true }));
  for (const path of ["docs/spec", "conformance/vectors", "tests"]) mkdirSync(join(root, path), { recursive: true });
  writeFileSync(
    join(root, "docs/spec/example.md"),
    "### ELF-EXAMPLE-01\n\nA reader MUST inspect the record. It SHOULD preserve its source.\n\n```\nMUST ignore this example\n```\n",
  );

  const map = requirementMap(root);
  assert.deepEqual(map.totals, { ids: 1, keywords: 2, idsWithoutVectors: 1 });
  assert.deepEqual(uncoveredRequirements(map), ["example.md: ELF-EXAMPLE-01"]);
  assert.deepEqual(map.requirements[0]?.roles, ["consumer"]);
});

test("the specification has an unversioned canonical address and a dated changelog", () => {
  const index = readFileSync("docs/spec/README.md", "utf8");
  const changelog = readFileSync("docs/spec/CHANGELOG.md", "utf8");
  assert.match(index, /^permalink: \/spec\/$/mu);
  const entries = [...changelog.matchAll(/^## (.+)$/gmu)].map(([, heading]) => heading);
  assert.ok(entries.length > 0);
  assert.ok(entries.every((heading) => /^\d{4}-\d{2}-\d{2}(?:\b|$)/u.test(heading!)));
});
