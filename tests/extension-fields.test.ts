import { ruleOutput } from "../src/data-update/rule-output.js";
import { Ajv2020 } from "ajv/dist/2020.js";
import { readRegister, removalsFor } from "../tools/schema-evolution/register.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { deadlineForVersion, legacyRule, registryV2Issues, type RegistryV2Rule } from "../src/registry.js";
import { isExtensionCopy } from "../tools/contracts/extension-copy.js";
import { readFileSync } from "node:fs";
const registry = JSON.parse(readFileSync("examples/registry.v2.example.json", "utf8"));
const rule: RegistryV2Rule = registry.rules[0];
test("only exact copies preserve historical evidence", () => {
  const before = {
    ...rule,
    releaseLineDeadlines: { "1": "2025-01-01" },
    "x-release-line-deadlines": { "1": "2025-01-01" },
  };
  const after = { ...rule, releaseLineDeadlines: { "1": "2025-01-01" } };
  assert.ok(isExtensionCopy(before, after));
  assert.ok(!isExtensionCopy(before, { ...after, provenance: { ...after.provenance, reviewer: "changed" } }));
  assert.ok(!isExtensionCopy(before, { ...after, deadline: "2026-01-01" }));
  after.releaseLineDeadlines["1"] = "2026-01-01";
  assert.ok(!isExtensionCopy(before, after));
  assert.equal(deadlineForVersion(after, "1.0.0"), "2026-01-01");
  assert.equal(deadlineForVersion(before, "1.0.0"), "2025-01-01");
});
test("identities use decoded PURLs without duplicate hints", () => {
  for (const [ecosystem, purl, key, expected] of [
    ["npm", "pkg:npm/%40org/lib", "package", "@org/lib"],
    ["dart", "pkg:pub/example", "package", "example"],
    ["github-actions", "pkg:github/actions/checkout", "action", "actions/checkout"],
  ] as const)
    assert.equal(legacyRule({ ...rule, ecosystem, purl })[key], expected);
});
test("registry rejects invalid optional metadata", () => {
  for (const fields of [
    { estimated: 0 },
    { endOfLifeMonth: "2024-13" },
    { releaseLineDeadlines: { "01": "2025-01-01" } },
    { calendarSequence: -1 },
    { usageScope: "other" },
  ])
    assert.ok(registryV2Issues({ ...registry, rules: [{ ...rule, ...fields }] }).length > 0);
});

test("each due extension is prohibited in new rules without closing sibling fields", () => {
  const schema = JSON.parse(readFileSync("schemas/rule.v2.schema.json", "utf8"));
  const validate = new Ajv2020().compile(schema);
  const register = readRegister(process.cwd());
  const report = JSON.parse(readFileSync("metrics/v1/removals.json", "utf8"));
  const due = removalsFor("0.2.7", register);
  assert.equal(due.length, 15);
  assert.deepEqual(
    report.items,
    due.map((entry) => ({ ...entry, disposition: "removed" })),
  );
  assert.ok(validate({ ...rule, "x-npm": { latest: "1.2.3" } }));
  for (const entry of register.entries.filter(
    (e) => e.schema === "schemas/rule.v2.schema.json" && e.removeIn === "0.2.7",
  )) {
    const [, , key, , field] = entry.pointer.split("/");
    const properties = field ? { [field]: "retired" } : {};
    assert.equal(validate({ ...rule, [key === "x-*" ? "x-sample" : key!]: properties }), false, entry.pointer);
  }
});

test("historical output preserves siblings, core precedence and signed input", () => {
  const old = {
    ...rule,
    "x-npm": { package: "request", latest: "1.2.3" },
    "x-ical": { sequence: 0 },
    "x-release-line-deadlines": { "1": "2020-03-01" },
    "x-usage": { scope: "source" },
    "x-ruby": { estimated: true, endOfLifeMonth: "2020-03" },
    estimated: false,
  };
  const original = structuredClone(old);
  assert.deepEqual(ruleOutput(old), {
    ...rule,
    "x-npm": { latest: "1.2.3" },
    calendarSequence: 0,
    releaseLineDeadlines: { "1": "2020-03-01" },
    usageScope: "source",
    endOfLifeMonth: "2020-03",
    estimated: false,
  });
  assert.deepEqual(old, original);
  assert.equal(ruleOutput(rule), rule);
});
