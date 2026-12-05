import assert from "node:assert/strict";
import { test } from "node:test";
import checkDeadline from "../../tools/rule-checks/deadline.js";

test("requires deadline evidence on new rules and warns on changed rules", () => {
  const rule = { id: "fixture.rule" };
  const added = { file: "registry/fixture.json", rule, before: undefined };
  assert.deepEqual(checkDeadline({ ...added, rule: { ...rule, deadline: "2016-04-26" } }), {});
  assert.deepEqual(checkDeadline({ ...added, rule: { ...rule, noDeadline: { reason: "vendor-gives-no-date" } } }), {});
  const missing = checkDeadline(added).issues;
  assert.equal(missing?.[0]?.ruleId, rule.id);
  assert.deepEqual(checkDeadline({ ...added, before: { ...rule } }).warnings, missing);
  assert.deepEqual(checkDeadline({ ...added, before: rule }), {});
});
