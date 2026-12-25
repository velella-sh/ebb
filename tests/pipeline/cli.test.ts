import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { toolWorkspace } from "../tool-workspace.js";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

function pipeline(t: TestContext, responses: string) {
  const { cwd, read, write, env, run: execute } = toolWorkspace(t);
  env.PATH = cwd + ":/usr/bin:/bin";
  env.RUNNER_TEMP = cwd;
  env.GITHUB_REPOSITORY = "test/ebb";
  write(
    "gh",
    `#!/bin/sh
set -eu
echo "$*" >> calls
case "$*" in
${responses}
*) exit 1 ;;
esac
`,
  );
  function run(tool: string, ...args: string[]) {
    const result = execute("pipeline/" + tool, ...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  return { cwd, read, write, run };
}

test("repair handles each failed matrix job and reruns only failed jobs once", (t) => {
  const jobs = ["go-2", "php-2", "dotnet-2", "custom"].map((name, id) => ({
    id,
    name: "draft (" + name + ")",
    conclusion: "failure",
    steps: [{ name: "import", conclusion: "failure" }],
  }));
  const { cwd, read, write, run } = pipeline(
    t,
    `
"api --paginate --slurp repos/test/ebb/actions/runs/7/jobs?per_page=100") echo '${JSON.stringify([{ jobs }])}' ;;
"api repos/test/ebb/check-runs/0/annotations") echo '[{"message":"selection pin expired"}]' ;;
"api repos/test/ebb/check-runs/1/annotations") echo '[{"message":"source moved"}]' ;;
"api repos/test/ebb/check-runs/2/annotations") echo '[{"message":"cache is stale"}]' ;;
"api repos/test/ebb/check-runs/3/annotations") echo '[{"message":"unknown failure"}]' ;;
"cache list "*) echo '[{"id":8,"key":"dotnet-2-old"},{"id":9,"key":"go-2-old"}]' ;;
"cache delete 8 --repo test/ebb"|"workflow run "*|"pr create "*|"api -X POST repos/test/ebb/actions/runs/7/rerun-failed-jobs") ;;
`,
  );
  write("git", '#!/bin/sh\necho "$*" >> git-calls\n');
  write("tools/importers/switches.json", "{}");
  mkdirSync(join(cwd, "tools/pipeline"));
  const catalog = "tools/pipeline/known-failures.json";
  copyFileSync(catalog, join(cwd, catalog));
  assert.match(run("rerun", "7", "1"), /No rerun/);
  assert.match(run("repair", "import.yml", "7", "1", "records"), /fixed:/);
  assert.deepEqual(
    JSON.parse(read("records/fix.json")).map((r: { action: string }) => r.action),
    ["refresh-selection", "source-heal", "reset-cache", "switch-off"],
  );
  assert.equal(JSON.parse(read("tools/importers/switches.json")).custom.status, "off");
  assert.match(read("git-calls"), /push --force-with-lease origin HEAD:refs\/heads\/automation\/switch-off-custom/);
  const calls = read("calls");
  assert.match(calls, /workflow run go-selection.yml/);
  assert.match(calls, /workflow run sources.yml/);
  assert.match(calls, /cache delete 8 /);
  assert.match(calls, /pr create .*--head automation\/switch-off-custom/);
  assert.equal(calls.match(/rerun-failed-jobs/g)?.length, 1);
});

test("collection deduplicates downloaded fixes, updates the report and skips active workflows", (t) => {
  const now = new Date().toISOString();
  const entry = {
    id: 7,
    event: "schedule",
    created_at: now,
    updated_at: now,
    status: "completed",
    conclusion: "success",
    html_url: "https://example.org/7",
  };
  const { cwd, read, write, run } = pipeline(
    t,
    `
"api --paginate --slurp repos/test/ebb/actions/workflows/import.yml/runs?"*) echo '${JSON.stringify([{ workflow_runs: [] }, { workflow_runs: [entry] }])}' ;;
"api repos/test/ebb/actions/runs/7/artifacts?"*) echo '{"artifacts":[{"name":"ebb-importer-summary-x","expired":true},{"name":"ebb-importer-summary-go-2","id":2,"expired":false}]}' ;;
"api repos/test/ebb/actions/artifacts?"*) echo '{"artifacts":[{"name":"ebb-pipeline-fix-7","id":1,"expired":false}]}' ;;
"api repos/test/ebb/actions/artifacts/2/zip") /bin/cat summary.zip ;;
"api repos/test/ebb/actions/artifacts/1/zip") /bin/cat fixes.zip ;;
"api repos/test/ebb/actions/runs?status=in_progress"*) echo '{"workflow_runs":[{"id":8,"path":".github/workflows/schedule.yml","run_started_at":"${now}"}]}' ;;
"workflow run pipeline-health.yml --repo test/ebb --ref main") ;;
`,
  );
  write(".github/workflows/import.yml", "");
  write(
    "fix.json",
    JSON.stringify([
      {
        runId: 7,
        workflow: "import.yml",
        importer: "go-2",
        failure: "expired-selection-pin",
        action: "refresh-selection",
      },
    ]),
  );
  write("tools/importers/switches.json", '{"custom":{"status":"off","reason":"changed"}}');
  write("docs/data-releases.md", "# Releases\n");
  write(
    "importer-summary.json",
    JSON.stringify({
      version: 1,
      importer: "go-2",
      ecosystem: "go",
      observedAt: now,
      requests: 2,
      bytes: 10,
      candidates: 1,
      drafts: 1,
      promoted: 0,
      carried: 0,
      quarantined: 0,
      failedGates: 0,
    }),
  );
  execFileSync("zip", ["-q", "summary.zip", "importer-summary.json"], { cwd });
  execFileSync("zip", ["-q", "fixes.zip", "fix.json"], { cwd });
  assert.match(run("collect"), /Recorded 1 automatic fixes/);
  assert.match(run("collect"), /Recorded 0 automatic fixes/);
  assert.equal(JSON.parse(read("metrics/pipeline/" + now.slice(0, 7) + ".json")).runs[0].importers[0].requests, 2);
  run("report");
  const summary = JSON.parse(read("metrics/pipeline/summary.json"));
  assert.equal(summary.automaticFixes, 1);
  assert.equal(summary.pipelines[0].runs, 1);
  assert.deepEqual(summary.importersOff, [{ importer: "custom", reason: "changed" }]);
  assert.match(read("docs/data-releases.md"), /Automatic fixes this week: 1/);
  assert.equal(run("cadence").trim(), "Dispatched pipeline-health.yml.");
});
