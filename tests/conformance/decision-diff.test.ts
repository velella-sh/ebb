import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { decisionDiff, type DecisionDiffOptions } from "../../src/index.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const directory = "tests/conformance/decision-diff";
const read = async (name: string) => JSON.parse(await readFile(`${directory}/${name}`, "utf8"));

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/decision-diff.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = await read("positive.json");
  const negative = await read("negative.json");
  assert.equal(validate(positive), true, JSON.stringify(validate.errors));
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateDecisionDiff(positive), true);
  assert.equal(standalone.validateDecisionDiff(negative), false);
});

test("decisionDiff reproduces the frozen fixture", async () => {
  const { input } = (await read("cases.json")) as { input: DecisionDiffOptions };
  const expected = await read("positive.json");
  assert.deepEqual({ ...decisionDiff(input), engine: expected.engine }, expected);
});

test("shared decision-diff fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok decision-diff typescript/m);
  assert.match(go, /^ok decision-diff go/m);
  assert.match(python, /^ok decision-diff python/m);
});
