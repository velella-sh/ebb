import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { standaloneValidators } from "../../src/validate/issues.js";
import { check } from "../../src/index.js";
import { EbbError } from "../../src/errors.js";

const directory = "tests/conformance/support-context";

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/support-context.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  assert.equal(validate(positive), true, JSON.stringify(validate.errors));
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateSupportContext(positive), true);
  assert.equal(standalone.validateSupportContext(negative), false);
});

test("check() reproduces the support-context fixture and context outcomes", async () => {
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const cases = JSON.parse(await readFile(`${directory}/cases.json`, "utf8"));
  const result = check(cases.purl, cases.version, { asOf: cases.asOf, context: cases.context });
  assert.ok(result.supportContext);
  assert.equal(
    typeof result.supportContext.snapshot.version === "string" || result.supportContext.snapshot.version === null,
    true,
  );
  assert.deepEqual({ ...result.supportContext, snapshot: positive.snapshot }, positive);
  const statuses = (context: Record<string, string>, asOf = cases.asOf) => {
    const answer = check(cases.purl, cases.version, { asOf, context });
    assert.ok(answer.supportContext);
    return Object.fromEntries(answer.supportContext.layers.map((layer) => [layer.layer, layer.status]));
  };
  const fixCount = (context: Record<string, string>) => {
    const answer = check(cases.purl, cases.version, { asOf: cases.asOf, context });
    assert.ok(answer.supportContext);
    return answer.supportContext.layers.find((layer) => layer.layer === "distribution")?.fixes?.length ?? 0;
  };
  assert.deepEqual(statuses(cases.context), cases.unknownEntitlement.layers);
  assert.deepEqual(statuses(cases.activeEntitlement.context), cases.activeEntitlement.layers);
  assert.deepEqual(statuses(cases.legacyEntitlement.context), cases.legacyEntitlement.layers);
  assert.deepEqual(statuses(cases.inactiveEntitlement.context), cases.inactiveEntitlement.layers);
  assert.deepEqual(statuses(cases.otherBuild.context), cases.otherBuild.layers);
  assert.deepEqual(statuses(cases.earlierDate.context, cases.earlierDate.asOf), cases.earlierDate.layers);
  assert.equal(fixCount(cases.activeEntitlement.context), cases.activeEntitlement.fixCount);
  assert.equal(fixCount(cases.otherBuild.context), cases.otherBuild.fixCount);
  const qualified = check(cases.purlQualifiers, cases.version, { asOf: cases.asOf });
  assert.ok(qualified.supportContext);
  assert.equal(qualified.supportContext.query.context.entitlement, "active");
  assert.equal(qualified.supportContext.layers.find((layer) => layer.layer === "managed-service")?.status, "supported");
  assert.throws(
    () => check(cases.purlQualifiers, cases.version, { asOf: cases.asOf, context: cases.conflictContext }),
    (error: unknown) => error instanceof EbbError && /conflict/iu.test(error.message),
  );
  const legacy = check(cases.purl, cases.version);
  assert.equal("supportContext" in legacy, false);
  const versionless = check(cases.purl, undefined, { context: cases.context });
  assert.equal(versionless.version, null);
  assert.equal("supportContext" in versionless, false);
});

test("shared support-context fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok support-context typescript/m);
  assert.match(go, /^ok support-context go/m);
  assert.match(python, /^ok support-context python/m);
});
