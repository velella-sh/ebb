import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { standaloneValidators } from "../../src/validate/issues.js";
import { checkProducer } from "../../src/conformance/producer.js";
import { requirementsOf, supports, type SupportResult } from "../../src/compat.js";

const directory = "tests/conformance/python-compatibility";

function answer(result: SupportResult, mode: "documented" | "declared") {
  return {
    status: result.status,
    reason:
      result.resolution?.reason ?? `${mode} evidence ${result.status === "unknown" ? "is unavailable" : result.status}`,
    row: "row" in result ? result.row : null,
  };
}

export function pythonCompatibilityReport(subject: string, version: string, runtime: string, runtimeVersion: string) {
  const documented = answer(
    supports(subject, version, runtime, runtimeVersion, { evidence: "documented" }),
    "documented",
  );
  const declared = answer(supports(subject, version, runtime, runtimeVersion, { evidence: "declared" }), "declared");
  const unknowns = [
    ...(documented.status === "unknown" ? [{ mode: "documented", reason: documented.reason }] : []),
    ...(declared.status === "unknown" ? [{ mode: "declared", reason: declared.reason }] : []),
  ];
  return {
    schemaVersion: "ebb.python-compatibility.v1" as const,
    query: { subject, version, runtime, runtimeVersion },
    requirements: requirementsOf(subject, version),
    documented,
    declared,
    unknowns,
  };
}

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/python-compatibility.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  assert.equal(validate(positive), true, JSON.stringify(validate.errors));
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validatePythonCompatibility(positive), true);
  assert.equal(standalone.validatePythonCompatibility(negative), false);
  const producer = await checkProducer(negative, "2026-12-22");
  assert.ok(producer.some((issue) => issue.includes("/documented/status")));
  assert.ok(producer.some((issue) => issue.includes("must match pattern")));
});

test("supports() and requirementsOf() reproduce the Python compatibility vector", async () => {
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const cases = JSON.parse(await readFile(`${directory}/cases.json`, "utf8")) as {
    subject: string;
    runtime: string;
    boundary: { outside: string; inside: string };
    cases: { version: string; runtimeVersion: string; documented: string; declared: string }[];
  };
  assert.deepEqual(
    pythonCompatibilityReport(
      positive.query.subject,
      positive.query.version,
      positive.query.runtime,
      positive.query.runtimeVersion,
    ),
    positive,
  );
  for (const vector of cases.cases) {
    const report = pythonCompatibilityReport(cases.subject, vector.version, cases.runtime, vector.runtimeVersion);
    assert.equal(report.documented.status, vector.documented, JSON.stringify(vector));
    assert.equal(report.declared.status, vector.declared, JSON.stringify(vector));
    if (vector.documented === "unknown") assert.ok(report.unknowns.some(({ mode }) => mode === "documented"));
  }
  assert.equal(
    pythonCompatibilityReport(cases.subject, cases.boundary.outside, cases.runtime, "3.14").documented.status,
    "not-supported",
  );
  assert.equal(
    pythonCompatibilityReport(cases.subject, cases.boundary.inside, cases.runtime, "3.14").documented.status,
    "supported",
  );
  assert.equal(requirementsOf(cases.subject, cases.boundary.outside).length, 2);
});

test("shared Python compatibility fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok python-compatibility typescript/m);
  assert.match(go, /^ok python-compatibility go/m);
  assert.match(python, /^ok python-compatibility python/m);
});
