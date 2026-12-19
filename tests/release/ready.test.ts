import { execFileSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { createHash } from "node:crypto";
import { toolWorkspace } from "../tool-workspace.js";
import assert from "node:assert/strict";
import { contribution } from "../../tools/contrib/proof.js";
import { readFileSync } from "node:fs";
import test from "node:test";
import { coverageTotals, evaluate, renderReport, type ReadinessInput } from "../../tools/release/ready.js";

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

test("0.2.6 permits only the three approved deferrals and the open verification issue", () => {
  const keys = JSON.parse(readFileSync("tools/release/acceptance.json", "utf8")).keys.filter(
    (k: { epic: number }) => k.epic >= 2295 && k.epic <= 2304,
  );
  assert.equal(keys.length, 10);
  const input = {
    ...ready,
    version: "0.2.6",
    keys,
    closedEpics: keys.map((k: { epic: number }) => k.epic),
    milestone: { state: "open", openIssues: 1, onlyReleaseCheck: true },
    mainChecks: [{ name: "check (node 24)", conclusion: "success" }],
    publicEvidence: ["contrib-merge-8", "issue-to-rule-7", "repo-autopilot-7", "milestone-debt-6"].map((id) => ({
      id,
      ok: true,
      detail: "ok",
    })),
  };
  const report = evaluate({ ...input, publicEvidence: input.publicEvidence.slice(-1) });
  assert.equal(report.ready, true);
  assert.deepEqual(
    report.epics
      .filter((e) => e.status === "deferred")
      .map((e) => e.epic)
      .sort(),
    [2295, 2297, 2303],
  );
  for (const issue of [2312, 2453, 2454]) assert.match(renderReport(report), new RegExp("0.2.7.*#" + issue));
  const releases = JSON.parse(readFileSync("tools/release/acceptance.json", "utf8")).keys.filter(
    (k: { epic: number }) => k.epic >= 2418 && k.epic <= 2445,
  );
  assert.equal(releases.length, 10);
  const current = {
    ...input,
    version: "0.2.7",
    keys: [...keys, ...releases],
    closedEpics: [...input.closedEpics, ...releases.map((k: { epic: number }) => k.epic)],
    publicEvidence: [],
  };
  const verified = evaluate(current);
  assert.equal(verified.ready, true);
  for (const issue of [2312, 2453, 2454]) assert.match(renderReport(verified), new RegExp("0.2.8.*#" + issue));
  for (const release of releases)
    assert.equal(
      evaluate({ ...current, closedEpics: current.closedEpics.filter((id) => id !== release.epic) }).ready,
      false,
    );
  assert.equal(evaluate({ ...current, mainChecks: [] }).ready, false);
  const next = { ...input, version: "0.2.8", milestone: { state: "closed", openIssues: 0 } };
  assert.equal(evaluate(next).ready, true);
  for (const proof of next.publicEvidence.slice(0, 3)) {
    assert.equal(evaluate({ ...next, publicEvidence: next.publicEvidence.filter((c) => c !== proof) }).ready, false);
  }
  for (const patch of [
    { milestone: { ...input.milestone, onlyReleaseCheck: false } },
    { milestone: { ...input.milestone, openIssues: 2 } },
    { mainChecks: [{ name: "check (node 24)", conclusion: "skipped" }] },
    { scorecard: { ...scorecard, checks: [{ name: "Dangerous-Workflow", score: 9 }] } },
    { scorecard: { ...scorecard, checks: [] } },
    { closedEpics: [2295] },
    { publicEvidence: [] },
    { keys: keys.slice(1) },
  ])
    assert.equal(evaluate({ ...input, ...patch }).ready, false);
});

test("CI coverage totals include each source and require branch measurements", () => {
  assert.deepEqual(coverageTotals("LF:3\nLH:2\nBRF:2\nBRH:1\nLF:5\nLH:3"), { LF: 8, LH: 5, BRF: 2, BRH: 1 });
  assert.throws(() => coverageTotals("LF:3\nLH:1"));
});

test("outside proof binds the rule and workflow links to an unreverted independent merge", () => {
  const repo = "https://github.com/velella-sh/ebb";
  const row = {
    sha: "a".repeat(40),
    at: 1,
    author: 42,
    ids: ["example"],
    outside: true,
    number: 123,
    inspection: 1,
    verification: 2,
  };
  const proof = {
    merge: row.sha,
    pull: repo + "/pull/123",
    inspection: repo + "/actions/runs/1",
    verification: repo + "/actions/runs/2",
    packedRun: repo + "/actions/runs/3",
    packed: { ruleId: "example" },
  };
  const history = { merged: [row], reverted: new Map<string, number>() };
  assert.equal(contribution("first", history, proof).ruleId, "example");
  assert.throws(() => contribution("issues", history, proof));
  const issueHistory = { ...history, merged: [{ ...row, issue: 22, product: true }] };
  assert.equal(contribution("issues", issueHistory, { ...proof, issue: repo + "/issues/22" }).ruleId, "example");
  assert.throws(() => contribution("first", issueHistory, proof));
  assert.throws(() => contribution("first", history, { ...proof, packed: { ruleId: "other" } }));
  assert.throws(() => contribution("first", history, { ...proof, verification: proof.inspection }));
  assert.throws(() => contribution("first", { ...history, merged: [{ ...row, outside: false }] }, proof));
  history.reverted.set(row.sha, 2);
  assert.throws(() => contribution("first", history, proof));
});

test("the release CLIs carry the readiness decision through preparation, acceptance and recording", (t) => {
  const { cwd, write, read, run, env } = toolWorkspace(t);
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
  json("registry/sample.json", { rules: [{}, {}, {}] });
  json("package/registry/sample.json", { rules: [{}, {}] });
  execFileSync("tar", ["-czf", "candidate.tgz", "package/registry"], { cwd });
  env.PATH += delimiter + process.env.PATH;
  json("metrics/growth/integrations.json", []);
  json("metrics/growth/releases.json", []);
  env.GITHUB_RUN_ID = "42";
  const recordArgs = ["0.2.6", "candidate.tgz", "2026.12.14", "evidence", "v0.2.6"];
  assert.equal(run("release/record", ...recordArgs).status, 1);
  json("metrics/scorecard/after-0.2.6.json", {
    date: day,
    repo: { commit: "abc" },
    score: 8,
    checks: [{ name: "Dangerous-Workflow", score: 10 }],
  });
  env.EBB_VERIFICATION_DIR = "verified";
  json("verified/readiness.md.json", { ready: true, version: "0.2.6" });
  const timing = {
    mainCI: { commit: "abc", run: "https://github.com/velella-sh/ebb/actions/runs/123" },
    coverage: { LF: 8, LH: 6, BRF: 2, BRH: 1 },
  };
  json("verified/verification.json", {
    ok: true,
    acceptance: [{ key: "tests-tidy-6", detail: JSON.stringify(timing) }],
  });
  json("verified/v0.2.6.json", [{ name: "sample", digest: "sha256:example" }]);
  json("verified/data-v2026.12.14.json", [{ name: "bundle", digest: "sha256:data" }]);
  const record = run("release/record", "0.2.6", "candidate.tgz", "2026.12.14", "evidence", "v0.2.6");
  assert.equal(record.status, 0, record.stderr);
  const evidence = JSON.parse(read("evidence"));
  assert.equal(evidence.rules.total, 2);
  assert.deepEqual(evidence.coverage, timing.coverage);
  assert.equal(evidence.dangerousWorkflow, 10);
  assert.equal(evidence.assets.data[0].name, "bundle");
  assert.equal(evidence.commit, "abc");
  assert.match(evidence.ciLinks[0], /runs\/42$/);
  assert.equal(
    evidence.tarballSha256,
    createHash("sha256")
      .update(readFileSync(join(cwd, "candidate.tgz")))
      .digest("hex"),
  );
  assert.equal(JSON.parse(read("metrics/growth/releases.json")).items[0].release.tarballSha256, evidence.tarballSha256);
});
