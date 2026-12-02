import assert from "node:assert/strict";
import { test } from "node:test";
import { declarationSchemaId, declarationStructure } from "../../src/validate/declaration.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const line = { versions: "vers:npm/*", endOfSupport: "2026-03-01" };
const valid = { $schema: declarationSchemaId, component: "pkg:npm/sample", lines: [line] };
const { validateDeclaration } = await standaloneValidators();

test("standalone declaration schema reports its requirement and field", () => {
  assert.deepEqual(declarationStructure(valid, validateDeclaration), []);
  const cases: [unknown, string, string][] = [
    [null, "", "01"],
    [{ component: valid.component, lines: valid.lines }, "/$schema", "01"],
    [{ ...valid, $schema: "wrong" }, "/$schema", "01"],
    [{ ...valid, component: undefined }, "/component", "01"],
    [{ ...valid, component: "pkg:npm/sample@1" }, "/component", "01"],
    [{ ...valid, policy: "http://example.test" }, "/policy", "01"],
    [{ ...valid, contact: "" }, "/contact", "01"],
    [{ ...valid, "extra/key~": true }, "/extra~1key~0", "01"],
    [{ ...valid, lines: [] }, "/lines", "02"],
    [{ ...valid, lines: {} }, "/lines", "02"],
    [{ ...valid, lines: [null] }, "/lines/0", "02"],
    [{ ...valid, lines: [{ endOfSupport: "2026-01-01" }] }, "/lines/0/versions", "02"],
    [{ ...valid, lines: [{ versions: line.versions }] }, "/lines/0", "02"],
    [{ ...valid, lines: [{ ...line, versions: "*" }] }, "/lines/0/versions", "02"],
    [{ ...valid, lines: [{ ...line, extra: true }] }, "/lines/0/extra", "02"],
    [{ ...valid, lines: [{ ...line, released: [] }] }, "/lines/0/released", "02"],
    [{ ...valid, lines: [{ ...line, released: { version: "1" } }] }, "/lines/0/released/date", "02"],
    [
      { ...valid, lines: [{ ...line, released: { version: "1", date: "2025-01-01", extra: true } }] },
      "/lines/0/released/extra",
      "02",
    ],
    [{ ...valid, lines: [{ ...line, released: { date: "2025-01-01" } }] }, "/lines/0/released/version", "02"],
    [{ ...valid, lines: [{ ...line, released: { version: "" } }] }, "/lines/0/released/version", "02"],
    [{ ...valid, lines: [{ ...line, released: { version: "1", date: "Jan 3" } }] }, "/lines/0/released/date", "02"],
    [
      { ...valid, lines: [{ ...line, endOfSupport: { date: "2026-01-01", planned: false } }] },
      "/lines/0/endOfSupport/planned",
      "03",
    ],
    [{ ...valid, lines: [{ ...line, endOfSupport: { planned: true } }] }, "/lines/0/endOfSupport/date", "03"],
    [{ ...valid, lines: [{ ...line, endOfSupport: "January" }] }, "/lines/0/endOfSupport", "03"],
    [{ ...valid, lines: [{ ...line, endOfSupport: { date: "2026-01-01" } }] }, "/lines/0/endOfSupport/planned", "03"],
    [
      { ...valid, lines: [{ ...line, endOfSupport: { date: "2026-01-01", planned: true, extra: true } }] },
      "/lines/0/endOfSupport/extra",
      "03",
    ],
    [{ ...valid, lines: [{ ...line, endOfSupport: 123 }] }, "/lines/0/endOfSupport", "03"],
    [{ ...valid, lines: undefined }, "", "02"],
    [{ ...valid, cle: "https://example.test/cle.json" }, "/cle", "06"],
    [{ ...valid, lines: undefined, cle: "http://example.test" }, "/cle", "06"],
  ];
  for (const [input, pointer, code] of cases) {
    const issues = declarationStructure(input, validateDeclaration);
    assert.ok(
      issues.some((issue) => issue.pointer === pointer && issue.id === `ELF-DECLARATION-${code}`),
      JSON.stringify({ input, pointer, issues }),
    );
  }
});
