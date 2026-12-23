import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as fc from "fast-check";
import { parseCheckAllInput } from "../dist/src/cli.js";
import { EbbError } from "../dist/src/errors.js";
import { validateRegistryV2 } from "../dist/src/registry.js";
import { RegistryValidationError } from "../dist/src/rule-guards.js";
import { readSbom } from "../dist/src/sbom/index.js";
import { declarationStructure } from "../dist/src/validate/declaration.js";
import { standaloneValidators } from "../dist/src/validate/issues.js";
import { declarationSemantics } from "../dist/src/validate/semantic.js";
import { isSyftDocument, readSyftDocument } from "../dist/src/xeol/index.js";
import { runs } from "./runs.ts";

const value = fc.jsonValue({ maxDepth: 4 });
const text = fc.string({ maxLength: 200 });
const purl = "pkg:npm/request@2.88.2";

test("registry loader returns a stable registry or a validation error", () => {
  const npm = JSON.parse(readFileSync(new URL("../registry/npm.json", import.meta.url), "utf8"));
  const document = fc.oneof(
    value,
    fc.constantFrom(...npm.rules).chain((rule) =>
      fc.tuple(fc.constantFrom(...Object.keys(rule)), value).map(([field, data]) => ({
        schemaVersion: "ebb.registry.v2",
        ecosystem: "npm",
        rules: [{ ...rule, [field]: data }],
      })),
    ),
  );
  fc.assert(fc.property(document, fc.boolean(), (input, asText) => {
    let registry;
    try {
      registry = validateRegistryV2(asText ? JSON.stringify(input) : input);
    } catch (error) {
      assert.ok(error instanceof RegistryValidationError, String(error));
      return;
    }
    assert.deepEqual(validateRegistryV2(JSON.stringify(registry)), registry);
  }), { numRuns: runs });
});

test("batch input extracts the same known package across its supported file shapes", () => {
  fc.assert(fc.property(value, text, (input, arbitraryText) => {
    const entries = [input, { purl }];
    const documents = [
      `${arbitraryText.replace(/[\r\n]/gu, " ").replace(/^/u, "#")}\n${purl}\n`,
      JSON.stringify(entries),
      JSON.stringify({ components: entries }),
      JSON.stringify({ artifacts: entries }),
      JSON.stringify({ packages: entries }),
      JSON.stringify({ "@graph": [input, { "@type": "Package", externalRefs: [{ locator: purl }] }] }),
    ];
    for (const document of documents) {
      const items = parseCheckAllInput(document);
      assert.deepEqual(items.at(-1), { purl: "pkg:npm/request", version: "2.88.2" });
      assert.ok(items.every((item) => typeof item.purl === "string" && typeof item.version === "string"));
    }
    assert.ok(Array.isArray(parseCheckAllInput(arbitraryText)));
  }), { numRuns: runs });
});

test("Syft detection and extraction agree on the artifact list", () => {
  fc.assert(fc.property(fc.array(fc.record({ purl: fc.constant(purl), name: text, version: text }), { maxLength: 12 }), (artifacts) => {
    const input = { artifacts, descriptor: { name: "syft" } };
    assert.ok(isSyftDocument(input));
    const { items } = readSyftDocument(input);
    assert.equal(items.length, artifacts.length);
  }), { numRuns: runs });
});

test("CycloneDX and SPDX readers return components or a documented input error", () => {
  const documents = fc.oneof(
    value,
    fc.array(value, { maxLength: 12 }).chain((entries) => fc.constantFrom(
      { bomFormat: "CycloneDX", specVersion: "1.6", components: entries },
      { spdxVersion: "SPDX-2.3", packages: entries },
      { "@context": "https://spdx.org/rdf/3.0.1/spdx-context.jsonld", "@graph": entries },
    )),
  );
  fc.assert(fc.property(documents, fc.boolean(), (input, asText) => {
    let result;
    try {
      result = readSbom(asText ? JSON.stringify(input) : input);
    } catch (error) {
      assert.ok(error instanceof EbbError && error.code === "data-unavailable", String(error));
      return;
    }
    assert.deepEqual(readSbom(JSON.stringify(input)), result);
    assert.ok(result.components.every(({ pointer }) => pointer.startsWith("/")));
  }), { numRuns: runs });
});

test("declaration structure and semantic diagnostics are deterministic", async () => {
  const { validateDeclaration } = await standaloneValidators();
  const seed = {
    $schema: "https://velella.sh/ebb/schemas/lifecycle/declaration.schema.json",
    component: "pkg:npm/sample",
    lines: [{ versions: "vers:npm/*", endOfSupport: "2026-03-01" }],
  };
  const documents = fc.oneof(
    value,
    fc.record({ versions: fc.oneof(text, fc.constant("vers:npm/*")), endOfSupport: value }).map((line) => ({ ...seed, lines: [line] })),
    fc.constant(seed),
  );
  const issues = (input: unknown) => {
    const structure = declarationStructure(input, validateDeclaration);
    return structure.length ? structure : declarationSemantics(input as Parameters<typeof declarationSemantics>[0]);
  };
  fc.assert(fc.property(documents, (input) => {
    const found = issues(input);
    assert.deepEqual(issues(JSON.parse(JSON.stringify(input))), found);
    assert.ok(found.every(({ id, pointer }) => /^ELF-DECLARATION-\d+$/u.test(id) && (pointer === "" || pointer.startsWith("/"))));
  }), { numRuns: runs });
});
