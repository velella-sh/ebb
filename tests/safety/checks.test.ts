import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { toolWorkspace } from "../tool-workspace.js";

test("release checks report missing snapshot rules and still run the accuracy gate", (t) => {
  const { write, run, read, env } = toolWorkspace(t);
  env.GITHUB_STEP_SUMMARY = "summary";
  const registry = JSON.parse(readFileSync("registry/android.json", "utf8"));
  const [rule, missing] = registry.rules;
  write("registry/android.json", JSON.stringify({ ...registry, rules: [rule] }));
  write("snapshot", JSON.stringify({ ...registry, rules: [rule, missing] }));
  write("cases/.keep", "");
  write("tools/rule-checks/evidence.json", '{"captures":[],"claims":{}}');
  write(
    "git",
    `#!/bin/sh
case "$*" in
 "rev-parse HEAD") echo head ;;
 "rev-parse --verify "*) echo base ;;
 "merge-base --is-ancestor 6ef1234c base") exit 1 ;;
 "merge-base --is-ancestor "*) exit 0 ;;
 "show -s --format=%cs "*) echo 2026-12-19 ;;
 "ls-tree --name-only "*:registry) echo android.json ;;
 "show "*:registry/android.json) /bin/cat snapshot ;;
 "ls-tree --name-only "*:metrics/accuracy) echo 2026-12.json ;;
 "show "*:metrics/accuracy/*) echo '{"rows":[],"responseHashes":[]}' ;;
 "archive "*) exit 1 ;;
 "rev-list "*|"show "*|"diff "*|"log "*) ;;
 *) echo "unexpected git $*" >&2; exit 1 ;;
esac`,
  );
  write("dist/tools/accuracy/compare.js", 'require("node:fs").copyFileSync(process.argv[2],process.argv[3]);');
  assert.equal(run("safety/checks", "pr", "base").status, 0);
  assert.match(run("safety/checks", "push", "base", "other").stderr, /Unknown safety check/);
  const accuracy = run("safety/checks", "push", "base", "accuracy");
  assert.equal(accuracy.status, 0, accuracy.stderr);
  assert.match(read("summary"), /"accuracy":true/);
  const result = run("safety/checks", "release", "base");
  assert.equal(result.status, 2);
  assert.ok(read("summary").includes(missing.id + " missing from release"), result.stderr);
  assert.match(read("summary"), /Replayed 1 unchanged/);
  assert.match(result.stderr, /git archive/);
});
