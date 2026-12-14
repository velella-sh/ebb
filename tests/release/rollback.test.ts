import assert from "node:assert/strict";
import test from "node:test";
import { previousGood, rollbackPlan } from "../../tools/release/rollback.js";
import { steps, verify } from "../../tools/release/verify-published.js";

test("previous good is the newest earlier plain version that is not deprecated", () => {
  const versions = ["0.2.1", "0.2.3", "0.2.4", "0.2.5", "0.3.0-rc.1"];
  assert.equal(previousGood("0.2.5", versions), "0.2.4");
  assert.equal(previousGood("0.2.5", versions, new Set(["0.2.4"])), "0.2.3");
  assert.throws(() => previousGood("0.2.1", versions), /No earlier/);
});

test("the plan deprecates, retags and never unpublishes", () => {
  const { commands } = rollbackPlan("0.2.5", "0.2.4", "post-release verification failed");
  const text = commands.map((c) => c.join(" ")).join("\n");
  assert.match(text, /npm deprecate @velella\/ebb@0\.2\.5 Withdrawn automatically: post-release verification failed/);
  assert.match(text, /npm dist-tag add @velella\/ebb@0\.2\.4 latest/);
  assert.match(text, /git tag -fa v0 v0\.2\.4\^\{\}/);
  assert.doesNotMatch(text, /unpublish/);
  assert.throws(() => rollbackPlan("0.2.5", "0.2.4", " "));
});

test("verification succeeds only when every step passes", () => {
  const list = steps("0.2.5", "velella-sh/ebb", "v0.2.5", "/tmp/clean");
  assert.equal(verify(list, () => ({ status: 0, output: "" })).ok, true);
  const forced = verify(list, (s) => ({ status: s.name === "site" ? 22 : 0, output: "x" }));
  assert.equal(forced.ok, false);
  assert.equal(forced.results.filter((r) => !r.ok).length, 1);
  assert.equal(verify([], () => ({ status: 0, output: "" })).ok, false);
});
