import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { createCompatibilityReader, type CompatibilityTable } from "../../src/compat.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const directory = "tests/conformance/javascript-compatibility";
const cases = JSON.parse(await readFile(`${directory}/cases.json`, "utf8")) as {
  tables: CompatibilityTable[];
  valid: Parameters<ReturnType<typeof createCompatibilityReader>["supports"]>;
};

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/javascript-compatibility.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  assert.equal(validate(positive), true, JSON.stringify(validate.errors));
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateJavascriptCompatibility(positive), true);
  assert.equal(standalone.validateJavascriptCompatibility(negative), false);
});

test("joint tuples keep row identity and reject cross-row pairs", () => {
  const reader = createCompatibilityReader(cases.tables);
  const valid = reader.supports(cases.valid as never);
  assert.equal(valid.status, "supported");
  assert.deepEqual(valid.acceptedRowIds, ["angular-20.2"]);
  const cross = reader.supports((cases as unknown as { crossRow: never }).crossRow);
  assert.equal(cross.status, "not-supported");
  assert.deepEqual(cross.acceptedRowIds, []);
  assert.equal(
    cross.candidates.some((candidate) => candidate.constraints.some((c) => c.status === "mismatched")),
    true,
  );
  const missing = reader.supports((cases as unknown as { missingPeer: never }).missingPeer);
  assert.equal(missing.candidates[0]?.constraints.length, 2);
  assert.equal(
    missing.candidates[0]?.constraints.some((c) => c.purl === "pkg:npm/rxjs"),
    false,
  );
});

test("shared javascript-compatibility fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok javascript-compatibility typescript/m);
  assert.match(go, /^ok javascript-compatibility go/m);
  assert.match(python, /^ok javascript-compatibility python/m);
});
