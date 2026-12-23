import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { timeline } from "../../src/index.js";

const directory = "tests/conformance/apple-submission-rules";
// The shared-field readers of the payload this profile reuses.
const readers = "tests/conformance/lifecycle-consequences";
const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));

test("the validator accepts the positive vector and rejects the negative one", async () => {
  const validate = new Ajv2020().compile(await json("schemas/lifecycle-consequences.v1.schema.json"));
  assert.ok(validate(await json(`${directory}/positive.json`)), JSON.stringify(validate.errors));
  assert.ok(!validate(await json(`${directory}/negative.json`)));
});

test("TypeScript, Go and Python read the shared fields", async () => {
  const expected = await json(`${directory}/expected.json`);
  const actual = timeline(expected.query.purl, expected.query.version, { asOf: expected.query.asOf });
  assert.deepEqual(
    actual.milestones.map(({ event }) => event),
    expected.events,
  );
  assert.deepEqual(
    actual.operations.map(({ status }) => status),
    expected.statuses,
  );
  execFileSync("go", ["run", `${readers}/reader.go`, directory]);
  execFileSync("python3", [`${readers}/reader.py`, directory]);
});
