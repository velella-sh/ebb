import { setToolEnv } from "../tool-workspace.js";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { waiting, warning } from "../../tools/autopilot/stale.js";
import { counts } from "../../tools/autopilot/report.js";

test("scheduled sweep rechecks stale items, refreshes green pulls and reports the previous week", async (t) => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "ebb-sweep-"));
  t.after(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  setToolEnv(t, {
    GITHUB_EVENT_NAME: "schedule",
    GITHUB_EVENT_PATH: "event.json",
    GITHUB_STEP_SUMMARY: "summary",
    UPDATE_TOKEN: "update",
    PATH: dir,
  });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-01-05T04:17:00Z") });
  writeFileSync("event.json", JSON.stringify({ schedule: "17 4 * * 1" }));
  writeFileSync(
    "gh",
    `#!/bin/sh
set -eu
[ "$1 $2 $3" = "run download 42" ]
/bin/mkdir "$9"
echo '${JSON.stringify({ ...counts(), replies: 2 })}' > "$9/counts.json"
`,
    { mode: 0o755 },
  );

  const label = { name: waiting };
  const item = { state: "open", labels: [label], user: { login: "author" }, updated_at: "2025-11-20" };
  const notice = { user: { login: "github-actions[bot]" }, body: warning, created_at: item.updated_at };
  const repo = { id: 1 };
  const pull = {
    state: "open",
    auto_merge: {},
    mergeable: true,
    base: { ref: "main", repo },
    head: { sha: "abc", repo },
  };
  const writes: [string, unknown][] = [];
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace("/repos/velella-sh/ebb/", "");
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (path === "/graphql") {
      assert.deepEqual(body.variables, { sha: "abc" });
      return Response.json({ data: { repository: { object: { statusCheckRollup: { state: "SUCCESS" } } } } });
    }
    if (init.method !== "GET") {
      if (init.method === "PUT") assert.equal(new Headers(init.headers).get("Authorization"), "Bearer update");
      writes.push([init.method + " " + path, body]);
      return new Response(null, { status: 204 });
    }
    if (path === "issues") return Response.json([1, 2, 3, 4].map((number) => ({ number })));
    if (path.endsWith("/events")) return Response.json([{ event: "labeled", label, created_at: "2025-11-01" }]);
    if (path === "issues/1/comments") return Response.json([{ user: item.user, created_at: "2025-11-02" }]);
    if (path === "issues/2/comments") return Response.json([]);
    if (path.endsWith("/comments")) return Response.json([notice]);
    if (path === "issues/4" && ++reads === 2) return Response.json({ ...item, updated_at: "2026-01-05" });
    if (path.startsWith("issues/")) return Response.json(item);
    if (path === "pulls")
      return Response.json([
        { ...pull, number: 5 },
        { number: 6, auto_merge: null },
      ]);
    if (path === "pulls/5") return Response.json(pull);
    if (path === "compare/main...abc") return Response.json({ behind_by: 1 });
    if (path === "actions/workflows/autopilot.yml/runs") {
      assert.equal(searchParams.get("created"), "2025-12-29..2026-01-04");
      return Response.json({
        workflow_runs: [
          { id: 42, run_attempt: 2, conclusion: "success" },
          { id: 43, run_attempt: 1, conclusion: "skipped" },
        ],
      });
    }
    assert.fail(path);
  });
  await import("../../tools/autopilot/index.js");
  assert.equal(reads, 2);
  assert.deepEqual(
    writes.map(([request]) => request),
    [
      "DELETE issues/1/labels/waiting-on-author",
      "POST issues/2/comments",
      "PATCH issues/3",
      "PUT pulls/5/update-branch",
    ],
  );
  assert.ok((writes[1]![1] as { body: string }).body.startsWith(warning));
  assert.deepEqual(writes[2]![1], { state: "closed", state_reason: "not_planned" });
  assert.deepEqual(writes[3]![1], { expected_head_sha: "abc" });
  assert.deepEqual(JSON.parse(readFileSync("counts.json", "utf8")), {
    ...counts(),
    warnings: 1,
    staleClosed: 1,
    branchesUpdated: 1,
  });
  const report = readFileSync("weekly.json", "utf8");
  assert.equal(readFileSync("summary", "utf8"), report);
  assert.deepEqual(JSON.parse(report), {
    schemaVersion: "ebb.metrics.v1",
    measuredAt: null,
    commit: null,
    ...counts(),
    weekStartingUTC: "2025-12-29",
    replies: 4,
  });
});
