import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseProduct, productIds } from "../../tools/accuracy/fetch.js";

test("extracts release cycles and response hashes from three recorded v1 responses", () => {
  for (const [product, line] of [
    ["nodejs", "20"],
    ["php", "8.3"],
    ["python", "3.11"],
  ] as const) {
    const bytes = readFileSync(`tests/fixtures/accuracy/${product}.json`);
    const value = parseProduct(product, bytes);
    const cycle = value.cycles.find(({ name }) => name === line);
    assert.ok(cycle?.released && cycle.latest && cycle.dates.eol);
    assert.match(value.sha256, /^[0-9a-f]{64}$/u);
    assert.equal(value.policy?.startsWith("https://"), true);
  }
  assert.throws(() => parseProduct("unknown", Buffer.from('{"result":{}}')), /Invalid/u);
  assert.deepEqual(productIds({ aliases: [{ endoflife: "b" }, { endoflife: "a" }, {}, { endoflife: "b" }] }), [
    "a",
    "b",
  ]);
});
