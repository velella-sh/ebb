import assert from "node:assert/strict";
import { test } from "node:test";
import { stale, day, waiting } from "../../tools/autopilot/stale.js";
test("wait thirty days, warn, then give seven days and reset on activity", () => {
  const check = (now: number, updated = 0, warned?: number) =>
    stale([waiting], false, updated * day, warned === undefined ? undefined : warned * day, now * day);
  assert.equal(check(29), undefined);
  assert.equal(check(30), "warn");
  assert.equal(check(36, 30, 30), undefined);
  assert.equal(check(37, 30, 30), "close");
  assert.equal(check(37, 31, 30), undefined);
});
test("protect maintainer, urgent, project waits and active milestones at both stages", () => {
  for (const notice of [undefined, 0]) {
    for (const l of ["lane: maintainer", "lane:maintainer", "priority:P0", "priority: P0"])
      assert.equal(stale([waiting, l], false, 0, notice, 40 * day), undefined);
    assert.equal(stale([], false, 0, notice, 40 * day), undefined);
    assert.equal(stale([waiting], true, 0, notice, 40 * day), undefined);
  }
});
