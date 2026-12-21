// Covers ELF-CONSEQUENCE-01, ELF-CONSEQUENCE-02, ELF-CONSEQUENCE-03, ELF-CONSEQUENCE-04 and ELF-CONSEQUENCE-05 with conformance/vectors/lifecycle-consequences.json.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { standaloneValidators } from "../../src/validate/issues.js";
import {
  asOf,
  check,
  timeline,
  type ConsequenceEvent,
  type ConsequenceMilestoneDefinition,
  type RegistryV2Rule,
} from "../../src/index.js";

const directory = "tests/conformance/lifecycle-consequences";
const lambdaPurl = "pkg:generic/aws-lambda-runtime/nodejs22.x";
const lambdaRuleId = "serverless.aws-lambda.nodejs22.x";

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/lifecycle-consequences.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  assert.equal(validate(positive), true);
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateLifecycleConsequences(positive), true);
  assert.equal(standalone.validateLifecycleConsequences(negative), false);
});

test("check() and timeline() reproduce the Lambda lifecycle-consequences fixture", async () => {
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const expected = JSON.parse(await readFile(`${directory}/expected.json`, "utf8"));
  const document = timeline(positive.query.purl, positive.query.version, { asOf: positive.query.asOf });
  assert.deepEqual(document, positive);
  assert.deepEqual(
    document.milestones.map(({ event }) => event),
    expected.events,
  );
  assert.deepEqual(
    document.operations.map(({ status }) => status),
    expected.statuses,
  );
  assert.ok(!document.milestones.some(({ event }) => event === "shutdown"));
  for (const operation of document.operations) assert.ok(operation.evidence.length > 0);

  const result = check(positive.query.purl, positive.query.version, { asOf: positive.query.asOf });
  assert.equal(result.status, "scheduled");
  const match = result.matches.find(({ ruleId }) => ruleId === lambdaRuleId);
  assert.ok(match);
  assert.equal(match.date, "2027-05-30");
  assert.deepEqual(
    match.consequences?.milestones.map(({ event }) => event),
    expected.events,
  );

  const before = timeline(lambdaPurl, positive.query.version, { asOf: "2027-07-28" });
  const onBlock = timeline(lambdaPurl, positive.query.version, { asOf: "2027-07-29" });
  const beforeUpdate = timeline(lambdaPurl, positive.query.version, { asOf: "2027-08-30" });
  const afterUpdate = timeline(lambdaPurl, positive.query.version, { asOf: "2027-08-31" });
  const status = (doc: typeof before, op: string) =>
    doc.operations.find(({ operation, scope }) => operation === op && scope === "function")?.status;
  assert.equal(status(before, "create"), "available");
  assert.equal(status(onBlock, "create"), "blocked");
  assert.equal(status(before, "update"), "available");
  assert.equal(status(beforeUpdate, "update"), "available");
  assert.equal(status(afterUpdate, "update"), "blocked");
  for (const doc of [before, onBlock, beforeUpdate, afterUpdate]) {
    assert.ok(!doc.milestones.some(({ event }) => event === "shutdown"));
  }
});

test("fixed fixture replays operation timelines, uncertain ranges and revised milestones", async () => {
  const cases = JSON.parse(await readFile(`${directory}/cases.json`, "utf8"));
  const fixture = JSON.parse(await readFile(`${directory}/rules.json`, "utf8")) as { rules: RegistryV2Rule[] };
  const base = fixture.rules[0]!;
  assert.ok(base);

  for (const vector of cases.cases as Array<{ id: string; asOf: string; statuses: Record<string, string> }>) {
    const doc = timeline(cases.purl, cases.version, { asOf: vector.asOf, rules: fixture.rules });
    const statuses = Object.fromEntries(
      doc.operations.map(({ operation, scope, status }) => [`${operation}/${scope}`, status]),
    );
    assert.deepEqual(statuses, vector.statuses, vector.id);
    for (const operation of doc.operations) assert.ok(operation.evidence.length > 0, vector.id);
  }

  // Legacy rules without explicit consequences expose only their derived legacy milestone,
  // never an operation they do not have evidence for.
  const legacyRule: RegistryV2Rule = structuredClone(base);
  legacyRule.id = "example.legacy-service";
  legacyRule.purl = "pkg:generic/legacy-service";
  delete legacyRule.consequences;
  const legacyDoc = timeline(legacyRule.purl, "1.0.0", { asOf: "2026-12-31", rules: [legacyRule] });
  assert.deepEqual(
    legacyDoc.milestones.map(({ event }) => event),
    ["maintenance-end"],
  );
  assert.deepEqual(
    legacyDoc.operations.map(({ operation, scope }) => `${operation}/${scope}`),
    ["use/package"],
  );
  assert.ok(!legacyDoc.milestones.some(({ event }) => event === "shutdown"));

  const source = {
    title: "Example lifecycle schedule",
    url: "https://example.test/schedule",
    pointer: "/schedule",
    accessedAt: "2026-12-22",
  };
  const milestone = (patch: Partial<ConsequenceMilestoneDefinition>): ConsequenceMilestoneDefinition => ({
    id: "m",
    event: "maintenance-end",
    operation: "use",
    scope: "service",
    date: "2027-06-01",
    datePrecision: "day",
    projection: "documented",
    source,
    ...patch,
  });
  const effects: Record<ConsequenceEvent, string> = {
    deprecation: "deprecated",
    "maintenance-end": "restricted",
    "security-end": "restricted",
    "creation-block": "blocked",
    "update-block": "blocked",
    billing: "restricted",
    "forced-upgrade": "restricted",
    "api-disablement": "blocked",
    shutdown: "blocked",
  };
  for (const [event, expectedStatus] of Object.entries(effects) as Array<[ConsequenceEvent, string]>) {
    const rule: RegistryV2Rule = {
      ...structuredClone(base),
      id: `example.effect.${event}`,
      purl: `pkg:generic/effect-${event}`,
      consequences: [milestone({ id: event, event })],
    };
    const active = timeline(rule.purl, "1.0.0", { asOf: "2027-06-01", rules: [rule] });
    const before = timeline(rule.purl, "1.0.0", { asOf: "2027-05-31", rules: [rule] });
    assert.equal(active.operations[0]?.status, expectedStatus, event);
    assert.equal(before.operations[0]?.status, "available", event);
  }

  // Sort by effective start then precision (day, month, range), keeping ties stable.
  const precisionRule: RegistryV2Rule = {
    ...structuredClone(base),
    id: "example.precision",
    purl: "pkg:generic/precision-service",
    consequences: [
      milestone({
        id: "range",
        event: "shutdown",
        operation: "invoke",
        scope: "api",
        range: { from: "2027-05-01", to: "2027-05-10" },
        datePrecision: "range",
        projection: "conditional",
      }),
      milestone({
        id: "month",
        event: "billing",
        operation: "use",
        scope: "account",
        date: "2027-05",
        datePrecision: "month",
        projection: "projected",
      }),
      milestone({ id: "day-a", event: "deprecation", operation: "use", scope: "runtime", date: "2027-05-01" }),
      milestone({ id: "day-b", event: "update-block", operation: "update", scope: "function", date: "2027-05-01" }),
    ],
  };
  const ordered = timeline(precisionRule.purl, "1.0.0", { asOf: "2027-05-05", rules: [precisionRule] });
  assert.deepEqual(
    ordered.milestones.map(({ id }) => id),
    ["example.precision:day-a", "example.precision:day-b", "example.precision:month", "example.precision:range"],
  );
  const state = (doc: typeof ordered, operation: string, scope: string) =>
    doc.operations.find((o) => o.operation === operation && o.scope === scope)?.status;
  assert.equal(state(ordered, "use", "runtime"), "deprecated");
  assert.equal(state(ordered, "use", "account"), "uncertain");
  assert.equal(state(ordered, "invoke", "api"), "uncertain");
  assert.equal(state(ordered, "update", "function"), "blocked");
  const afterRange = timeline(precisionRule.purl, "1.0.0", { asOf: "2027-06-01", rules: [precisionRule] });
  assert.equal(state(afterRange, "invoke", "api"), "blocked");
  assert.equal(state(afterRange, "use", "account"), "restricted");
  const beforeDay = timeline(precisionRule.purl, "1.0.0", { asOf: "2027-04-30", rules: [precisionRule] });
  assert.equal(state(beforeDay, "use", "runtime"), "available");
  assert.equal(state(beforeDay, "update", "function"), "available");

  // Revising one milestone leaves unaffected events and the legacy check response stable.
  const revised: RegistryV2Rule = structuredClone(precisionRule);
  const revisedDay = revised.consequences?.find(({ id }) => id === "day-a");
  assert.ok(revisedDay);
  revisedDay.date = "2027-05-02";
  const originalDoc = timeline(precisionRule.purl, "1.0.0", { asOf: "2027-05-05", rules: [precisionRule] });
  const revisedDoc = timeline(revised.purl, "1.0.0", { asOf: "2027-05-05", rules: [revised] });
  for (const id of ["day-b", "month", "range"]) {
    assert.deepEqual(
      revisedDoc.milestones.find(({ id: value }) => value === `example.precision:${id}`),
      originalDoc.milestones.find(({ id: value }) => value === `example.precision:${id}`),
      id,
    );
  }
  const originalCheck = asOf("2027-05-05", { rules: [precisionRule] }).check(precisionRule.purl, "1.0.0");
  const revisedCheck = asOf("2027-05-05", { rules: [revised] }).check(revised.purl, "1.0.0");
  for (const key of ["status", "asOf", "version"] as const) {
    assert.deepEqual(revisedCheck[key], originalCheck[key], key);
  }
  for (const key of ["ruleId", "event", "date", "datePrecision", "daysLeft", "replacement", "sources"] as const) {
    assert.deepEqual(revisedCheck.matches[0]?.[key], originalCheck.matches[0]?.[key], key);
  }
});

test("shared lifecycle-consequences fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok lifecycle-consequences typescript/m);
  assert.match(go, /^ok lifecycle-consequences go/m);
  assert.match(python, /^ok lifecycle-consequences python/m);
});
