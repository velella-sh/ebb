import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { checkProducer } from "../../src/conformance/producer.js";
import {
  createCompatibilityReader,
  supports,
  type CompatibilityTable,
  type DatabaseDriverCompatibilityResult,
} from "../../src/compat.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const directory = "tests/conformance/database-driver-compatibility";
const cases = JSON.parse(await readFile(`${directory}/cases.json`, "utf8")) as {
  tables: CompatibilityTable[];
  valid: Record<string, unknown>;
  crossAxis: Record<string, unknown>;
  missingServer: Record<string, unknown>;
  missingThirdAxis: Record<string, unknown>;
  prerelease: Record<string, unknown>;
  mysqlOldMajor: Record<string, unknown>;
  mysql81: Record<string, unknown>;
};

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/database-driver-compatibility.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  assert.equal(validate(positive), true, JSON.stringify(validate.errors));
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateDatabaseDriverCompatibility(positive), true);
  assert.equal(standalone.validateDatabaseDriverCompatibility(negative), false);
  const producer = await checkProducer(negative, "2026-12-22");
  assert.ok(producer.some((issue) => issue.includes("/status")));
});

test("joint driver tuples keep row identity and preserve unknown axes", () => {
  const reader = createCompatibilityReader(cases.tables);
  const valid = reader.supports(cases.valid as never);
  assert.equal(valid.schemaVersion, "ebb.database-driver-compatibility.v1");
  assert.equal(valid.status, "supported");
  assert.deepEqual(valid.acceptedRowIds, ["pgjdbc-42.7"]);

  const cross = reader.supports(cases.crossAxis as never);
  assert.equal(cross.status, "not-supported");
  assert.deepEqual(cross.acceptedRowIds, []);
  assert.deepEqual(
    cross.candidates[0]?.constraints.map((constraint) => constraint.status),
    ["matched", "mismatched"],
  );

  const missingServer = reader.supports(cases.missingServer as never);
  assert.equal(missingServer.status, "unknown");
  assert.deepEqual(
    missingServer.candidates[0]?.constraints.map((constraint) => constraint.status),
    ["matched", "missing"],
  );

  const missingThird = reader.supports(cases.missingThirdAxis as never);
  assert.equal(missingThird.status, "unknown");
  assert.deepEqual(
    missingThird.candidates[0]?.constraints.map((constraint) => constraint.status),
    ["matched", "matched", "missing"],
  );

  const prerelease = reader.supports(cases.prerelease as never);
  assert.equal(prerelease.status, "unknown");
  assert.deepEqual(
    prerelease.candidates[0]?.constraints.map((constraint) => constraint.status),
    ["missing", "matched"],
  );

  const oldMajor = reader.supports(cases.mysqlOldMajor as never);
  assert.equal(oldMajor.status, "not-supported");
  assert.deepEqual(
    oldMajor.candidates[0]?.constraints.map((constraint) => constraint.status),
    ["matched", "mismatched"],
  );
  assert.equal(reader.supports(cases.mysql81 as never).status, "supported");
});

test("documented driver query overload returns the database result type", () => {
  const query = {
    subject: "pkg:maven/org.postgresql/postgresql" as const,
    version: "42.7.15",
    runtimes: [
      { purl: "pkg:generic/java", version: "17" },
      { purl: "pkg:generic/postgresql", version: "16.4" },
    ],
  };
  const bundled: DatabaseDriverCompatibilityResult = supports(query);
  assert.equal(bundled.schemaVersion, "ebb.database-driver-compatibility.v1");
  const reader = createCompatibilityReader(cases.tables);
  const fromReader: DatabaseDriverCompatibilityResult = reader.supports(query);
  assert.equal(fromReader.schemaVersion, "ebb.database-driver-compatibility.v1");
});

test("shared database-driver-compatibility fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok database-driver-compatibility typescript/m);
  assert.match(go, /^ok database-driver-compatibility go/m);
  assert.match(python, /^ok database-driver-compatibility python/m);
});
