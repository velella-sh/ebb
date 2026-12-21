import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { standaloneValidators } from "../../src/validate/issues.js";
import { documentedSupport, firstSupporting, resolveEvidence, type CompatibilityTable } from "../../src/compat.js";
import { check } from "../../src/index.js";

const directory = "tests/conformance/evidence-resolution";

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/evidence-resolution.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  assert.equal(validate(positive), true);
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateEvidenceResolution(positive), true);
  assert.equal(standalone.validateEvidenceResolution(negative), false);
});

test("check() and firstSupporting() reproduce the evidence-resolution fixture", async () => {
  const cases = JSON.parse(await readFile(`${directory}/cases.json`, "utf8"));
  const tables = await Promise.all(
    ["runtime-support.compat.json", "runtime-support-declared.compat.json"].map(
      async (name) => JSON.parse(await readFile(`registry/tables/${name}`, "utf8")) as CompatibilityTable,
    ),
  );
  for (const vector of cases.supports) {
    const answer = documentedSupport(cases.subject, vector.version, cases.runtime, cases.runtimeVersion);
    assert.equal(answer.status, vector.status, vector.version);
    assert.ok("row" in answer && answer.row.kind === vector.kind, vector.version);
  }
  const legacy = firstSupporting(cases.subject, cases.runtime, cases.runtimeVersion);
  assert.ok(legacy.status === "supported");
  assert.equal(legacy.version, cases.legacyFirstSupporting.version);
  assert.equal(legacy.row.kind, cases.legacyFirstSupporting.kind);
  const documented = firstSupporting(cases.subject, cases.runtime, cases.runtimeVersion, {
    evidence: "documented",
  });
  assert.ok(documented.status === "supported");
  assert.equal(documented.version, cases.documentedFirstSupporting.version);
  assert.equal(documented.row.kind, cases.documentedFirstSupporting.kind);
  assert.equal(
    documentedSupport(cases.subject, cases.prerelease.version, cases.runtime, cases.prerelease.runtimeVersion).status,
    cases.prerelease.status,
  );
  const lifecycle = check(cases.lifecycle.purl, cases.lifecycle.version, cases.lifecycle.asOf);
  assert.equal(lifecycle.status, cases.lifecycle.status);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const resolved = resolveEvidence(tables, positive.query);
  assert.deepEqual(resolved, positive);
});

test("shared evidence-resolution fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok evidence-resolution typescript/m);
  assert.match(go, /^ok evidence-resolution go/m);
  assert.match(python, /^ok evidence-resolution python/m);
});
