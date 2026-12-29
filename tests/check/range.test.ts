import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkRange } from "../../src/check-core.js";
import { BUNDLED_ECOSYSTEMS, setDataLoader } from "../../src/data/load.js";
import { createJsonLoader } from "../../src/data/loader.js";
import { VersError } from "../../src/vers.js";

interface Vector {
  id: string;
  purl: string;
  range: string;
  rules: string[];
  expected: { status: string; overlaps: string[] };
}

const vectors = JSON.parse(readFileSync("conformance/vectors/range.json", "utf8")) as Vector[];
const rule = (purl: string, ecosystem: string) => (vers: string, index: number) => ({
  id: `fixture.range.${index}`,
  ecosystem,
  purl,
  vers,
  event: "end-of-life",
  title: "Synthetic rule",
  summary: "Fixture for range verdicts.",
  severity: "low",
  deadline: "2025-01-01",
  sources: [{ title: "Fixture evidence", url: "https://example.test/policy", accessedAt: "2024-01-01" }],
  provenance: { observedAt: "2024-01-01", reviewedAt: "2024-01-01", reviewer: "fixture", method: "manual" },
});

test("the vectors give all four answers", () => {
  assert.deepEqual([...new Set(vectors.map(({ expected }) => expected.status))].sort(), [
    "affected",
    "no-data",
    "partly-affected",
    "unaffected",
  ]);
});

for (const vector of vectors) {
  test(`range vector ${vector.id}`, () => {
    const type = vector.purl.slice("pkg:".length, vector.purl.indexOf("/"));
    const ecosystem = { pypi: "python", maven: "java" }[type] ?? type;
    const registry = (name: string, rules: unknown[]) => ({
      schemaVersion: "ebb.registry.v2",
      ecosystem: name,
      rules,
    });
    setDataLoader(
      createJsonLoader({
        // One maven purl can route to several registries; the unused ones are empty.
        ...Object.fromEntries(BUNDLED_ECOSYSTEMS.map((name) => [name, registry(name, [])])),
        [ecosystem]: registry(ecosystem, vector.rules.map(rule(vector.purl, ecosystem))),
      }),
    );
    const result = checkRange(vector.purl, vector.range, { asOf: "2026-01-01" });
    assert.equal(result.status, vector.expected.status);
    assert.deepEqual(
      result.matches.map((match) => match.overlap),
      vector.expected.overlaps,
    );
    assert.equal(result.coverage, vector.rules.length ? undefined : "none");
  });
}

test("an invalid range is rejected", () => {
  for (const range of [">=1.0.0", "vers:npm/>=not a version", "vers:nope/>=1"]) {
    assert.throws(() => checkRange("pkg:npm/example", range), VersError, range);
  }
});

test("checkRange does not count prereleases an npm range cannot pick", () => {
  setDataLoader(
    createJsonLoader({
      ...Object.fromEntries(
        BUNDLED_ECOSYSTEMS.map((name) => [name, { schemaVersion: "ebb.registry.v2", ecosystem: name, rules: [] }]),
      ),
      npm: {
        schemaVersion: "ebb.registry.v2",
        ecosystem: "npm",
        rules: [rule("pkg:npm/example", "npm")("vers:npm/7.18.6|7.21.4-esm", 0)],
      },
    }),
  );
  assert.equal(checkRange("pkg:npm/example", "vers:npm/>=7.18.7").status, "unaffected");
});
