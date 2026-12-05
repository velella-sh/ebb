import assert from "node:assert/strict";
import { test } from "node:test";
import { check, createEbb } from "../../src/index.js";

const purl = "pkg:github/nodejs/node";
const version = "22.0.0";
const asOf = "2026-04-01";

test("root and scoped check accept both reference-day forms without changing results", () => {
  const instance = createEbb({ ecosystems: ["nodejs"], asOf });
  for (const evaluate of [check, instance.check]) {
    const dated = evaluate(purl, version, asOf);
    assert.equal(dated.asOf, asOf);
    assert.deepEqual(evaluate(purl, version, { asOf }), dated);
    assert.deepEqual(evaluate(purl, version, {}), evaluate(purl, version));
    for (const badDay of ["", "2026-02-29", "2026-04-01T00:00:00Z"]) {
      const expected = { name: "EbbError", message: new RegExp(`"${badDay}" is not a date`), code: "invalid-date" };
      assert.throws(() => evaluate(purl, version, badDay), expected);
      assert.throws(() => evaluate(purl, version, { asOf: badDay }), expected);
    }
  }
  assert.equal(instance.check(purl, version, {}).asOf, asOf);
  assert.equal(instance.check(purl, version, { asOf: "2027-01-01" }).asOf, "2027-01-01");
});
