import assert from "node:assert/strict";
import test from "node:test";

import { enrichSbom } from "../../src/sbom/index.js";

const eol = "cdx:lifecycle:milestone:endOfLife";
const evidenceBase = "https://velella.sh/ebb/api/v1/rules/";

test("CycloneDX enrichment preserves the input, order, unknown fields and unrelated evidence", () => {
  const input = {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    version: 1,
    dependencies: [{ ref: "app", dependsOn: ["python"] }],
    metadata: { component: { type: "application", name: "app" } },
    components: [
      {
        name: "CPython",
        purl: "pkg:generic/python@3.10.14",
        "bom-ref": "python",
        vendorMetadata: { keep: true },
        properties: [{ name: "environment", value: "build" }],
        externalReferences: [{ type: "website", url: "https://python.org/" }],
        components: [{ name: "unknown", purl: "pkg:npm/ebb-test-unknown@1.0.0" }],
      },
      { name: "bad PURL", purl: "pkg:%ZZ", version: "1.0.0" },
    ],
  };
  const original = structuredClone(input);
  const result = enrichSbom(input);
  const document = result.document as typeof input;
  const [python, bad] = document.components;
  assert.deepEqual(result.summary, { checked: 2, enriched: 1, notIdentified: ["app", "bad PURL"] });
  assert.deepEqual(python?.properties?.slice(0, 3), [
    { name: "environment", value: "build" },
    { name: eol, value: "2026-10-01" },
    { name: "ebb:lifecycle:ruleId", value: "python.runtime.eol-3.10-and-older" },
  ]);
  assert.ok(
    python?.externalReferences?.some(
      (ref) => ref.type === "evidence" && ref.url === `${evidenceBase}python.runtime.eol-3.10-and-older.json`,
    ),
  );
  assert.deepEqual(python?.externalReferences?.[0], input.components[0]?.externalReferences?.[0]);
  assert.deepEqual(python?.vendorMetadata, { keep: true });
  assert.deepEqual(python?.components, original.components[0]?.components);
  assert.deepEqual(bad, original.components[1]);
  assert.deepEqual(document.dependencies, original.dependencies);
  assert.deepEqual(input, original);
  assert.deepEqual(enrichSbom(document), result);
  assert.equal(JSON.stringify(enrichSbom(document).document), JSON.stringify(document));
});

test("a likely rule retains its SBOM evidence without a definitive milestone", () => {
  const input = {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    components: [{ name: "gulp-util", purl: "pkg:npm/gulp-util@3.0.8" }],
  };
  const { document, summary } = enrichSbom(input);
  const component = (
    document as typeof input & {
      components: { properties: { name: string; value: string }[] }[];
    }
  ).components[0];
  assert.equal(summary.enriched, 1);
  assert.ok(
    component?.properties.some(
      ({ name, value }) => name === "ebb:lifecycle:ruleId" && value === "npm.package.gulp-util.deprecated",
    ),
  );
  assert.equal(
    component?.properties.some(({ name }) => name === eol),
    false,
  );
});

test("CycloneDX refresh retains supplier data and removes milestone values owned by Ebb", () => {
  const input = {
    bomFormat: "CycloneDX",
    specVersion: "1.7",
    components: [
      { name: "Supplier day", purl: "pkg:generic/python@3.10.14", properties: [{ name: eol, value: "2026-10-02" }] },
      { name: "Ebb day", purl: "pkg:generic/python@3.10.14", properties: [{ name: "unrelated", value: "yes" }] },
    ],
  };
  const first = enrichSbom(input).document as typeof input & {
    components: { externalReferences?: unknown[] }[];
  };
  assert.deepEqual(
    first.components[0]?.properties?.filter(({ name }) => name === eol),
    input.components[0]?.properties,
  );
  const changed = first.components[1];
  assert.ok(changed);
  changed.purl = "pkg:npm/ebb-test-unknown@9.0.0";
  const refreshed = enrichSbom(first).document as typeof first;
  assert.deepEqual(refreshed.components[1]?.properties, input.components[1]?.properties);
  assert.deepEqual(refreshed.components[1]?.externalReferences, []);
});

test("automatic detection refuses unsupported versions and mismatched options", () => {
  assert.throws(() => enrichSbom({ bomFormat: "CycloneDX", specVersion: "2.0" }), /Expected CycloneDX/);
  assert.throws(() => enrichSbom({ bomFormat: "CycloneDX", specVersion: "1.6" }, "spdx"), /matching --format/);
  assert.throws(
    () => enrichSbom({ bomFormat: "CycloneDX", specVersion: "1.7", components: [null] }),
    /expected objects/,
  );
});
