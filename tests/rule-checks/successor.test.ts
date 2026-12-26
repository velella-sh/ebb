import assert from "node:assert/strict";
import { test } from "node:test";
import checkSuccessor from "../../tools/rule-checks/successor.js";

test("requires successor evidence on removals and added rules, and warns on other changed rules", () => {
  const file = "registry/npm.json";
  const rule = { id: "removed", event: "removed" };
  const check = (fields: Record<string, unknown>, before?: typeof rule) =>
    checkSuccessor({ file, rule: { ...rule, ...fields }, before });

  assert.equal(check({}).issues?.[0]?.ruleId, rule.id);
  assert.equal(check({ event: "end-of-extended-support", replacements: [] }).issues?.length, 1);
  assert.equal(check({}, rule).issues?.[0]?.ruleId, rule.id);
  assert.equal(checkSuccessor({ file, rule, before: rule }).issues?.length, 1);
  const ended = { ...rule, event: "end-of-life" };
  assert.equal(checkSuccessor({ file, rule: ended, before: rule }).warnings?.length, 1);
  assert.deepEqual(checkSuccessor({ file, rule: ended, before: ended }), {});
  const named = { event: "deprecated", purl: "pkg:npm/demo", replacement: "npm install supported" };
  assert.deepEqual(check(named, rule), {});
  assert.equal(check(named).issues?.length, 1);
  assert.deepEqual(check({ replacements: [{ purl: "pkg:npm/demo", name: "Demo", kind: "successor" }] }), {});
  assert.deepEqual(check({ noSuccessor: { reason: "vendor-names-none", source: "https://example.com/policy" } }), {});
  assert.deepEqual(check({ event: "not-a-lifecycle-event" }), {});
});
