import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Ajv } from "ajv";

import { enrichSbom } from "../../src/sbom/index.js";

function json(path: string): object {
  return JSON.parse(readFileSync(path, "utf8"));
}

for (const version of ["1.6", "1.7"]) {
  test(`enriched CycloneDX ${version} generator output validates against the official schema offline`, () => {
    const base = "schemas/vendor/cyclonedx-";
    const references = ["spdx.schema.json", "jsf-0.82.schema.json"];
    if (version === "1.7") references.push("cryptography-defs.schema.json");
    const ajv = new Ajv({ strict: false, validateFormats: false });
    for (const ref of references) ajv.addSchema(json(`${base}${version}/${ref}`));
    const validate = ajv.compile(json(`${base}${version}.schema.json`));
    const fixture = json(`tests/fixtures/sbom/cyclonedx-${version}.json`) as { components: unknown[] };
    const input = {
      ...fixture,
      components: [
        ...fixture.components,
        { type: "application", name: "CPython", version: "3.10.14", purl: "pkg:generic/python@3.10.14" },
      ],
    };
    assert.ok(validate(input), JSON.stringify(validate.errors));
    const { document, summary } = enrichSbom(input, "cyclonedx");
    assert.ok(summary.enriched >= 2);
    assert.ok(validate(document), JSON.stringify(validate.errors));
    const text = JSON.stringify(document);
    assert.match(text, /cdx:lifecycle:milestone:endOfLife/);
    assert.match(text, /npm\.package\.vue/);
    assert.deepEqual(enrichSbom(document).document, document);
  });
}

for (const version of ["1.3", "1.4"]) {
  test(`CycloneDX ${version} keeps valid, replaceable lifecycle evidence`, () => {
    const base = "schemas/vendor/cyclonedx-";
    const ajv = new Ajv({ strict: false, validateFormats: false });
    ajv.addSchema(json(`${base}1.6/spdx.schema.json`));
    ajv.addSchema(json(`${base}1.6/jsf-0.82.schema.json`));
    const validate = ajv.compile(json(`${base}${version}.schema.json`));
    const supplier = { type: "documentation", url: "https://sass-lang.com/documentation/", comment: "Vendor guide" };
    const input = {
      bomFormat: "CycloneDX",
      specVersion: version,
      version: 1,
      components: [
        {
          type: "library",
          name: "node-sass",
          version: "9.0.0",
          purl: "pkg:npm/node-sass@9.0.0",
          properties: [{ name: "environment", value: "build" }],
          externalReferences: [supplier],
        },
      ],
    };
    assert.ok(validate(input), JSON.stringify(validate.errors));
    const result = enrichSbom(input);
    assert.equal(result.summary.enriched, 1);
    const document = result.document as typeof input;
    assert.equal(document.specVersion, version);
    assert.ok(validate(document), JSON.stringify(validate.errors));
    const component = document.components[0];
    assert.ok(component);
    assert.ok(component.externalReferences.length >= 3);
    assert.ok(component.externalReferences.every((ref) => ref.type === "documentation"));
    assert.deepEqual(component.externalReferences[0], supplier);
    assert.ok(component.properties.some((property) => property.name === "ebb:lifecycle:ruleId"));
    assert.deepEqual(enrichSbom(document), result);

    component.purl = "pkg:npm/ebb-test-unknown@9.0.0";
    const refreshed = enrichSbom(document).document as typeof input;
    assert.deepEqual(refreshed.components[0]?.externalReferences, [supplier]);
    assert.deepEqual(refreshed.components[0]?.properties, input.components[0]?.properties);
    assert.ok(validate(refreshed), JSON.stringify(validate.errors));
  });
}
