import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { hasPriorNotice } from "../../tools/schema-evolution/check.js";
import { compareCatalogs } from "../../tools/schema-evolution/diff.js";
import { requirementMap, uncoveredRequirements } from "../../tools/spec/requirements.js";

function assertCompleteCoverage(map: ReturnType<typeof requirementMap>): void {
  assert.deepEqual(
    uncoveredRequirements(map),
    [],
    "Add a conformance vector and retain named process checks with a reason",
  );
}

test("the committed requirement map matches the specification, vectors and tests", () => {
  const committed = JSON.parse(readFileSync("conformance/requirements.json", "utf8"));
  const generated = requirementMap();
  assert.deepEqual(generated, committed, "Run node dist/tools/spec/requirements.js and commit the updated map");
  assertCompleteCoverage(generated);
  const publication = generated.requirements.find((row) => row.process)!;
  assert.equal(uncoveredRequirements({ ...generated, requirements: [{ ...publication, vectors: [] }] }).length, 1);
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
  assert.throws(() => assertCompleteCoverage(map), /example\.md: ELF-EXAMPLE-01/u);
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

test("publication examples exercise the canonical address, schema comparator and notice order", () => {
  const index = readFileSync("docs/spec/README.md", "utf8");
  const permalink = index.match(/^permalink: (.+)$/mu)![1];
  const vectors = JSON.parse(readFileSync("conformance/vectors/publication.json", "utf8"));
  for (const { id, input, expected } of vectors) {
    if ("address" in input) {
      assert.deepEqual({ valid: input.address === `https://velella.sh/ebb${permalink}` }, expected, id);
    } else if ("before" in input) {
      const changes = compareCatalogs(new Map([["rule.json", input.before]]), new Map([["rule.json", input.after]]));
      assert.deepEqual(
        changes.map((change) => change.class),
        [expected.class],
        id,
      );
    } else {
      const tags = input.published.map((version: string) => `v${version}`);
      assert.deepEqual({ priorNotice: hasPriorNotice(tags, input.announcedIn, input.replacedIn) }, expected, id);
    }
  }
});
