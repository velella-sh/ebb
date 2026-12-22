import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { optimizeSupport, type SupportOptimizerOptions, type SupportOptimizerResult } from "../../src/index.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const directory = "tests/conformance/support-optimizer";

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/support-optimizer.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  assert.equal(validate(positive), true, JSON.stringify(validate.errors));
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateSupportOptimizer(positive), true);
  assert.equal(standalone.validateSupportOptimizer(negative), false);
});

test("optimizeSupport reproduces the frozen support-optimizer fixture", async () => {
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8")) as SupportOptimizerResult;
  const expected = JSON.parse(await readFile(`${directory}/expected.json`, "utf8"));
  const cases = JSON.parse(await readFile(`${directory}/cases.json`, "utf8")) as { input: SupportOptimizerOptions };
  const result = optimizeSupport(cases.input);
  assert.deepEqual(result, positive);
  assert.equal(result.status, "feasible");
  assert.equal(result.best?.guaranteedDays, 812);
  assert.equal(result.best?.guaranteedDays, expected.bestDays);
  assert.equal(result.best?.limitingComponent.purl, "pkg:pypi/django");
  assert.equal(result.best?.limitingComponent.version, "5.2.8");
  assert.ok(result.ranked.some((tuple) => tuple.guaranteedDays === 729));
  assert.equal(result.best?.guaranteedDays >= 730, true);
  assert.equal(result.unknown[0]?.reason, "unknown-end-date");
  assert.equal(result.complete, false);
});

test("shared support-optimizer fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok support-optimizer typescript/m);
  assert.match(go, /^ok support-optimizer go/m);
  assert.match(python, /^ok support-optimizer python/m);
});
