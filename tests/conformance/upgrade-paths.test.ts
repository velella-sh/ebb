import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { upgradePaths, type UpgradePathsOptions } from "../../src/index.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const directory = "tests/conformance/upgrade-paths";
const read = async (name: string) => JSON.parse(await readFile(`${directory}/${name}`, "utf8"));

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/upgrade-paths.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = await read("positive.json");
  const negative = await read("negative.json");
  assert.equal(validate(positive), true, JSON.stringify(validate.errors));
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateUpgradePaths(positive), true);
  assert.equal(standalone.validateUpgradePaths(negative), false);
});

test("upgradePaths reproduces the frozen fixture", async () => {
  const { input } = (await read("cases.json")) as { input: UpgradePathsOptions };
  assert.deepEqual(upgradePaths(input), await read("positive.json"));
});

test("shared upgrade-paths fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok upgrade-paths typescript/m);
  assert.match(go, /^ok upgrade-paths go/m);
  assert.match(python, /^ok upgrade-paths python/m);
});
