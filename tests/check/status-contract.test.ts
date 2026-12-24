import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { check } from "../../src/check.js";
import { resultStatuses } from "../../src/result.js";
import { readJson } from "../schemas/fixtures.js";

const AS_OF = "2026-04-01";
/** The frozen status set. Adding, renaming or removing a value must change this list on purpose. */
const FROZEN = ["ok", "deprecated", "unsupported", "end-of-life", "removed", "scheduled", "no-data"];

test("the check status set is frozen across the types, the schema and the docs", async () => {
  assert.deepEqual([...resultStatuses], FROZEN);
  const schema = (await readJson("schemas/result.v1.schema.json")) as { $defs: { status: { enum: string[] } } };
  assert.deepEqual(schema.$defs.status.enum, FROZEN);
  const model = readFileSync("docs/result-model.md", "utf8");
  assert.ok(model.includes(FROZEN.map((status) => `"${status}"`).join(" \\| ")));
});

test("affected, not-affected and no-data are distinct outcomes", () => {
  const affected = check("pkg:generic/golang", "1.25.4", AS_OF);
  assert.notEqual(affected.status, "ok");
  assert.ok(affected.matches.length > 0);
  assert.equal("coverage" in affected, false);

  const notAffected = check("pkg:generic/golang", "1.26.0", AS_OF);
  assert.deepEqual([notAffected.status, notAffected.matches, "coverage" in notAffected], ["ok", [], false]);

  const noData = check("pkg:npm/ebb-spec-unknown-example", "1.0.0", AS_OF);
  assert.deepEqual([noData.status, noData.matches, noData.coverage], ["no-data", [], "none"]);
});

test("a versionless check reports no-data for an unknown component and never ok", () => {
  assert.equal(check("pkg:npm/ebb-spec-unknown-example").status, "no-data");
});

test("the result schema accepts coverage none and rejects other values", async () => {
  const { Ajv2020 } = await import("ajv/dist/2020.js");
  const validate = new Ajv2020({ strict: false }).compile(await readJson("schemas/result.v1.schema.json"));
  const base = { schemaVersion: 1, matches: [], version: "1.0.0" };
  assert.ok(validate({ ...base, status: "ok", coverage: "none" }), JSON.stringify(validate.errors));
  assert.ok(validate({ ...base, status: "ok" }));
  assert.ok(validate({ ...base, status: "no-data", coverage: "none" }), JSON.stringify(validate.errors));
  assert.equal(validate({ ...base, status: "ok", coverage: "known" }), false);
});
