import { toolWorkspace } from "../tool-workspace.js";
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

test("published verification records a failed install and rollback restores the previous tags", (t) => {
  const { cwd, write, read, run, env } = toolWorkspace(t);
  env.TMPDIR = cwd;
  write(
    "npm",
    `#!/bin/sh
case "$1" in
 init) exit 0 ;;
 install) echo "unavailable"; exit 1 ;;
 view) echo '["0.2.4","0.2.5","0.3.0-rc.1"]' ;;
 *) echo "$*" >> npm-calls ;;
esac`,
  );
  write("git", '#!/bin/sh\necho "$*" >> git-calls');
  const result = run("release/verify-published", "0.2.5", "verification");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /npm install/);
  assert.equal(JSON.parse(read("verification")).ok, false);
  assert.match(run("release/rollback", "0.2.4", "broken").stderr, /No earlier/);
  const rollback = run("release/rollback", "0.2.5", "broken");
  assert.equal(rollback.status, 0, rollback.stderr);
  assert.match(read("npm-calls"), /deprecate @velella\/ebb@0.2.5 .*broken\ndist-tag add @velella\/ebb@0.2.4 latest/);
  assert.match(read("git-calls"), /tag -fa v0 v0.2.4\^\{\} .*\npush origin v0 --force/);
});
