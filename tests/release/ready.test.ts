import { createHash } from "node:crypto";
import { toolWorkspace } from "../tool-workspace.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { evaluate, renderReport, type ReadinessInput } from "../../tools/release/ready.js";

const scorecard = JSON.parse(readFileSync("metrics/scorecard/latest.json", "utf8")) as { date: string };
const now = Date.parse(scorecard.date) + 1000;

const ready: ReadinessInput = {
  version: "0.2.5",
  now,
  milestone: { state: "closed", openIssues: 0 },
  mainChecks: [{ name: "check", conclusion: "success" }],
  scorecard: { ...scorecard, score: 7.5 },
  apiCheckPassed: true,
  safety: { weekEnding: new Date(now).toISOString().slice(0, 10), quarantines: 0, importersOff: 0 },
  precision: { baselineDisagreements: 18, candidateDisagreements: 18 },
  recoveryProof: {
    transient: { failedRun: "https://example.test/1", recoveredAttempt: 2, finalConclusion: "success" },
    known: { failedRun: "https://example.test/2", recoveredAttempt: 2, finalConclusion: "success" },
    comparison: { matches: true },
  },
  closedEpics: [2152],
  keys: [
    { key: "purl-switch-9", epic: 2152, run: ["true"] },
    { key: "importer-kit-9", epic: 2162 },
  ],
};

test("a ready fixture passes every condition and lists the epic table", () => {
  const report = evaluate(ready);
  assert.equal(report.ready, true);
  assert.deepEqual(
    report.epics.map((e) => [e.key, e.status]),
    [
      ["purl-switch-9", "usable"],
      ["importer-kit-9", "deferred"],
    ],
  );
  assert.match(renderReport(report), /Result: \*\*ready\*\*/);
});

test("each failed condition blocks the release and names its reason", () => {
  const cases: [Partial<ReadinessInput>, string][] = [
    [{ milestone: { state: "open", openIssues: 3 } }, "milestone-closed"],
    [{ mainChecks: [{ name: "ci", conclusion: "failure" }] }, "main-green"],
    [{ scorecard: { ...scorecard, score: 6.9 } }, "scorecard"],
    [{ apiCheckPassed: false }, "no-breaking-change"],
    [{ safety: { weekEnding: "2026-01-01", quarantines: 1, importersOff: 0 } }, "safety-checks"],
    [{ precision: { baselineDisagreements: 1, candidateDisagreements: 2 } }, "precision-gates"],
    [{ recoveryProof: { ...ready.recoveryProof!, comparison: { matches: false } } }, "recovery-proof"],
  ];
  for (const [patch, id] of cases) {
    const report = evaluate({ ...ready, ...patch });
    assert.equal(report.ready, false, id);
    assert.equal(report.conditions.find((c) => !c.ok)?.id, id);
    assert.match(renderReport(report), /not ready/);
  }
});

test("unreadable facts never count as passing", () => {
  const report = evaluate({
    ...ready,
    milestone: null,
    mainChecks: null,
    scorecard: null,
    safety: null,
    precision: null,
    recoveryProof: null,
  });
  assert.equal(report.conditions.filter((c) => !c.ok).length, 6);
  assert.equal(report.ready, false);
});

test("the release CLIs carry the readiness decision through preparation, acceptance and recording", (t) => {
  const { write, read, run, env } = toolWorkspace(t);
  const day = new Date().toISOString().slice(0, 10);
  const safety = { ...ready.safety, ...ready.precision, weekEnding: day };
  const json = (name: string, value: unknown) => write(name, JSON.stringify(value));
  for (const file of ["package.json", "jsr.json", "server.json"]) json(file, { version: ready.version });
  json("tools/release/acceptance.json", {
    keys: [{ key: "smoke", epic: 2152, run: ["/bin/sh", "-c", 'test -s "$EBB_TEST_TARBALL"'] }],
  });
  json("metrics/safety/summary.json", safety);
  json("metrics/pipeline/recovery-proof.json", ready.recoveryProof);
  json("metrics/scorecard/latest.json", { ...(ready.scorecard as object), date: new Date().toISOString() });
  write("npm", '#!/bin/sh\n[ "$*" = "run api:check --silent" ]');
  write(
    "gh",
    `#!/bin/sh
case "$2" in
 */milestones*) echo '[{"title":"patch","state":"closed","open_issues":0}]' ;;
 */commits/main) echo '{"sha":"abc"}' ;;
 */commits/abc/check-runs*) echo '${JSON.stringify({ check_runs: ready.mainChecks })}' ;;
 */issues/2152) echo '{"state":"closed"}' ;;
 *) exit 1 ;;
esac`,
  );
  const check = run("release/ready", "patch", "report");
  assert.equal(check.status, 0, check.stderr);
  assert.match(read("report"), /Result: \*\*ready/);
  assert.equal(run("release/ready", "unknown", "missing").status, 1);
  assert.equal(JSON.parse(read("missing.json")).ready, false);
  json("pulls.json", [{ number: 12, title: "Fix CLI" }]);
  write("changes.md", "Updated rules");
  const prepare = run("release/prepare", "notes", "pulls.json", "changes.md");
  assert.equal(prepare.stdout.trim(), "0.2.6", prepare.stderr);
  assert.match(read("notes"), /Fix CLI \(#12\)/);
  assert.equal(JSON.parse(read("server.json")).version, "0.2.6");
  write("candidate.tgz", "sample");
  const accept = run("release/accept", "report.json", "candidate.tgz", "results", "wrong");
  assert.equal(accept.status, 1);
  assert.deepEqual(
    JSON.parse(read("results")).map((r: { ok: boolean }) => r.ok),
    [true, false],
  );
  write("git", '#!/bin/sh\n[ "$2" = "refs/tags/v0.2.6^{commit}" ] && echo abc');
  json("registry/sample.json", { rules: [{}, {}] });
  json("metrics/growth/integrations.json", []);
  json("metrics/growth/releases.json", []);
  env.GITHUB_RUN_ID = "42";
  const record = run("release/record", "0.2.6", "candidate.tgz", "2026.12.14", "evidence", "v0.2.6");
  assert.equal(record.status, 0, record.stderr);
  const evidence = JSON.parse(read("evidence"));
  assert.equal(evidence.rules.total, 2);
  assert.equal(evidence.commit, "abc");
  assert.match(evidence.ciLinks[0], /runs\/42$/);
  assert.equal(evidence.tarballSha256, createHash("sha256").update("sample").digest("hex"));
  assert.equal(JSON.parse(read("metrics/growth/releases.json")).items[0].release.tarballSha256, evidence.tarballSha256);
});
