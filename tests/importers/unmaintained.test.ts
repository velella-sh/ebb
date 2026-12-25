import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { registryV2Issues, type RegistryV2, validateRegistryV2 } from "../../src/registry.js";
import { producerIssues } from "../../src/conformance/producer.js";
import {
  normalizeObservations,
  type RepositoryLink,
  type UnmaintainedCapture,
  verifiedRepository,
} from "../../tools/importers/unmaintained.js";

test("ELF-COMPONENT-05: reviewed observations replay against the published registry envelopes", async () => {
  const capture: UnmaintainedCapture = JSON.parse(
    readFileSync("importer-evidence/unmaintained/2026-12-20.json", "utf8"),
  );
  const { registries, unavailable, unverified } = normalizeObservations(capture);
  assert.deepEqual(
    unverified.map(({ purl }) => purl),
    ["pkg:npm/left-pad"],
  );
  for (const [ecosystem, rows] of registries) {
    const registry = validateRegistryV2(readFileSync(`registry/${ecosystem}.json`, "utf8"));
    assert.deepEqual(registry.unmaintained, rows, ecosystem);
  }
  assert.deepEqual(
    unavailable.map(({ purl }) => purl),
    ["pkg:composer/doctrine/cache", "pkg:golang/github.com/golang/dep"],
  );
  const evidenceOnly: RegistryV2 = {
    schemaVersion: "ebb.registry.v2",
    ecosystem: "python",
    rules: [],
    unmaintained: registries.get("python")!,
  };
  assert.deepEqual(await producerIssues(evidenceOnly, capture.observedAt), []);
});

test("ELF-COMPONENT-06: an inclusive threshold uses UTC publication days and requires a complete inventory", () => {
  const source = { kind: "publications" as const, title: "Package registry", url: "https://example.test/registry" };
  const sample = (dates: (string | null)[]) =>
    normalizeObservations({
      observedAt: "2026-12-20",
      packages: [{ ecosystem: "npm", purl: "pkg:npm/example", checks: [{ ...source, dates }] }],
    });
  assert.equal(sample(["2024-12-20T23:00:00Z"]).registries.size, 1);
  assert.equal(sample(["2024-12-20T23:00:00-02:00"]).registries.size, 0);
  assert.equal(sample(["2024-12-20", null]).unavailable.length, 1);
  assert.equal(sample(["2024-02-30"]).unavailable.length, 1);
  const invalid: RegistryV2 = {
    schemaVersion: "ebb.registry.v2",
    ecosystem: "npm",
    rules: [],
    unmaintained: sample(["2024-12-20"]).registries.get("npm")!,
  };
  const signal = invalid.unmaintained![0]!.evidence[0]!;
  assert.equal(signal.kind, "publication-inactive");
  signal.thresholdDays += 1;
  assert.ok(registryV2Issues(invalid).some((issue) => issue.includes("threshold")));
});

test("repository links: every labelled hard case resolves as expected, and uncertain ones stay unknown", () => {
  const cases: (RepositoryLink & { kind: string; purl: string; fullName: string; expected: string | null })[] =
    JSON.parse(readFileSync("tests/fixtures/repository-links.json", "utf8"));
  for (const { kind, purl, fullName, expected, ...link } of cases) {
    assert.equal(verifiedRepository(purl, fullName, link) ?? null, expected, `${kind}: ${purl}`);
  }
});
