import assert from "node:assert/strict";
import { toolWorkspace } from "../tool-workspace.js";
import { test } from "node:test";
import { ready } from "../../tools/contrib/merge.js";
const checks = [
  "check (node 24)",
  "Registry gates",
  "Registry accuracy",
  "Registry canary",
  "Schema compatibility",
].map((name) => ({ name, bucket: "pass" }));
test("missing, pending and failed checks block merging", () => {
  assert.ok(ready(checks));
  assert.ok(!ready(checks.slice(1)));
  for (const bucket of ["pending", "fail", "cancel"]) assert.ok(!ready([...checks, { name: "extra", bucket }]));
});

test("fork publication ties the check and squash record to the verified head and author", (t) => {
  const { cwd, read, write, env, run: execute } = toolWorkspace(t);
  const head = "a".repeat(40);
  const merged = "b".repeat(40);
  const pr = {
    state: "open",
    base: { ref: "main", sha: "base", repo: { id: 1 } },
    head: { sha: head, repo: { id: 2, fork: true } },
    user: { id: 77 },
    author_association: "NONE",
  };
  const decision = { ids: ["example.rule"], author: 77, inspection: 42 };
  Object.assign(env, {
    PR: "12",
    HEAD_SHA: head,
    RUNNER_TEMP: cwd,
    GITHUB_RUN_ID: "99",
    GITHUB_OUTPUT: "output",
    RESULT: "success",
  });
  write(
    "git",
    `#!/bin/sh
case "$*" in
 "rev-parse HEAD") echo base ;;
 "fetch --no-tags origin refs/pull/12/head") ;;
 "rev-parse FETCH_HEAD") echo "$HEAD_SHA" ;;
 *) exit 1 ;;
esac`,
  );
  write(
    "gh",
    `#!/bin/sh
set -eu
case "$1 $2" in
  "api repos/velella-sh/ebb/actions/workflows/contrib-verify.yml/runs?"*) echo '{"workflow_runs":[{"id":42,"head_repository":{"id":2}}]}' ;;
  "api repos/velella-sh/ebb/actions/runs/42/artifacts") echo '{"artifacts":[{"id":7,"name":"registry-submission","expired":false}]}' ;;
  "api repos/velella-sh/ebb/actions/artifacts/7/zip") echo fixture ;;
  "pr checks") echo '${JSON.stringify(checks)}' ;;
  "api repos/velella-sh/ebb/pulls/12") echo '${JSON.stringify(pr)}' ;;
  "api repos/velella-sh/ebb/check-runs") /bin/cat > check; echo '{}' ;;
  "api repos/velella-sh/ebb/pulls/12/merge")
    [ "$4" = "PUT" ]
    /bin/cat > merge
    echo '{"merged":true,"sha":"${merged}"}' ;;
  *) exit 1 ;;
esac
`,
  );
  function run(command: string, patch: Partial<typeof decision> & { carried?: boolean } = {}) {
    write("decision.json", JSON.stringify({ ...decision, ...patch }));
    return execute("contrib/merge", command);
  }
  write(
    "unzip",
    `#!/bin/sh
echo '{"number":12,"head":"outdated"}'`,
  );
  assert.match(execute("contrib/merge", "inspect").stderr, /Wrong submission/);
  const report = run("report", { carried: true });
  assert.equal(report.status, 0, report.stderr);
  const check = JSON.parse(read("check"));
  assert.equal(check.conclusion, "neutral");
  assert.equal(check.head_sha, head);
  assert.match(run("publish", { carried: true }).stderr, /Deferred/);
  assert.match(run("publish", { author: 78 }).stderr, /Author changed/);
  const result = run("publish");
  assert.equal(result.status, 0, result.stderr);
  const request = JSON.parse(read("merge"));
  assert.equal(request.sha, head);
  assert.equal(request.merge_method, "squash");
  assert.match(request.commit_message, /^Ebb-Contribution: /);
  const record = Buffer.from(request.commit_message.split(": ")[1], "base64").toString();
  assert.deepEqual(JSON.parse(record), { ...decision, number: 12, verification: 99, outside: true });
  assert.equal(read("output"), "merged=" + merged + "\n");
});
