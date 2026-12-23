import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { timeline } from "../../src/index.js";

const directory = "tests/conformance/apple-submission-rules";
const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));

test("the validator accepts the positive vector and rejects the negative one", async () => {
  const validate = new Ajv2020().compile(await json("schemas/lifecycle-consequences.v1.schema.json"));
  assert.ok(validate(await json(`${directory}/positive.json`)), JSON.stringify(validate.errors));
  assert.ok(!validate(await json(`${directory}/negative.json`)));
});

test("TypeScript reads the shared fields", async () => {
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
});
