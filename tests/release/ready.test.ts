import { execFileSync } from "node:child_process";
import { delimiter, join } from "node:path";
import { createHash } from "node:crypto";
import { toolWorkspace } from "../tool-workspace.js";
import assert from "node:assert/strict";
import { contribution } from "../../tools/contrib/proof.js";
import { readFileSync } from "node:fs";
import test from "node:test";
import { coverageTotals, evaluate, renderReport, type ReadinessInput, newerThan } from "../../tools/release/ready.js";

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

test("quarantines, switched-off importers and a stale summary each block the release", () => {
  const condition = (patch: Partial<typeof ready.safety>) =>
    evaluate({ ...ready, version: "0.3.0", safety: { ...ready.safety!, ...patch } }).conditions.find(
      (c) => c.id === "safety-checks",
    )!;
  assert.equal(condition({}).ok, true);
  assert.match(condition({ quarantines: 2, importersOff: 3 }).detail, /2 quarantines, 3 importers switched off/);
  assert.equal(condition({ quarantines: 2 }).ok, false);
  assert.equal(condition({ importersOff: 3 }).ok, false);
  assert.equal(condition({ weekEnding: "2026-01-01" }).ok, false);
});

test("every version after 0.3.0 needs the Node 24 check, however far ahead", () => {
  for (const version of ["0.3.1", "0.3.2", "1.0.0"])
    assert.ok(
      evaluate({ ...ready, version }).conditions.some((c) => c.id === "npm-check"),
      version,
    );
  assert.equal(newerThan("0.2.10", "0.2.9"), true);
});

test("only 0.3.1 and 0.3.2 accept quarantines and switched-off importers, never a stale summary", () => {
  const safety = { ...ready.safety!, quarantines: 2, importersOff: 3 };
  const condition = (patch: Partial<ReadinessInput>) =>
    evaluate({ ...ready, safety, ...patch }).conditions.find((c) => c.id === "safety-checks")!;
  assert.equal(condition({ version: "0.3.1" }).ok, true);
  assert.match(condition({ version: "0.3.1" }).detail, /2 quarantines, 3 importers switched off/);
  assert.match(condition({ version: "0.3.2" }).detail, /Accepted for 0\.3\.2/);
  assert.equal(condition({ version: "0.3.3" }).ok, false);
  assert.equal(condition({ version: "0.3.1", safety: { ...safety, weekEnding: "2026-01-01" } }).ok, false);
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
  const depthKeys = JSON.parse(readFileSync("tools/release/acceptance.json", "utf8")).keys.filter(
    (k: { epic: number }) => k.epic >= 2463 && k.epic <= 2471,
  );
  assert.equal(depthKeys.length, 9);
  const depth = {
    ...input,
    version: "0.2.8",
    keys: [...keys, ...depthKeys],
    closedEpics: [...input.closedEpics, ...depthKeys.map((k: { epic: number }) => k.epic)],
    publicEvidence: [{ id: "owner-decision", ok: true, detail: "ok" }],
  };
  const result = evaluate(depth);
  assert.equal(result.ready, true);
  for (const issue of [2312, 2453, 2454]) assert.match(renderReport(result), new RegExp("0.2.9.*#" + issue));
  for (const key of depthKeys)
    assert.equal(evaluate({ ...depth, closedEpics: depth.closedEpics.filter((id) => id !== key.epic) }).ready, false);
  assert.equal(evaluate({ ...depth, publicEvidence: [] }).ready, false);
  assert.equal(evaluate({ ...depth, mainChecks: ready.mainChecks }).ready, false);
  assert.equal(evaluate({ ...depth, milestone: { ...depth.milestone, onlyReleaseCheck: false } }).ready, false);
  const coverageKeys = JSON.parse(readFileSync("tools/release/acceptance.json", "utf8")).keys.filter(
    (k: { epic: number }) => k.epic >= 2516 && k.epic <= 2525,
  );
  assert.equal(coverageKeys.length, 10);
  const coverage = {
    ...input,
    version: "0.2.9",
    keys: [...keys, ...coverageKeys],
    closedEpics: [...input.closedEpics, ...coverageKeys.map((k: { epic: number }) => k.epic)],
    publicEvidence: [],
  };
  const candidate = evaluate(coverage);
  assert.equal(candidate.ready, true);
  assert.match(renderReport(candidate), /#2556/);
  for (const issue of [2312, 2453, 2454]) assert.match(renderReport(candidate), new RegExp("0.2.10.*#" + issue));
  for (const key of coverageKeys) {
    assert.equal(
      evaluate({ ...coverage, closedEpics: coverage.closedEpics.filter((id) => id !== key.epic) }).ready,
      false,
    );
    assert.equal(
      evaluate({ ...coverage, keys: coverage.keys.filter((k: { epic: number }) => k !== key) }).ready,
      false,
    );
  }
  assert.equal(evaluate({ ...coverage, mainChecks: ready.mainChecks }).ready, false);
  assert.equal(evaluate({ ...coverage, apiCheckPassed: false }).ready, false);
  assert.equal(evaluate({ ...coverage, milestone: { ...coverage.milestone, onlyReleaseCheck: false } }).ready, false);
  const sunsetKeys = JSON.parse(readFileSync("tools/release/acceptance.json", "utf8")).keys.filter(
    (k: { epic: number }) => k.epic >= 2568 && k.epic <= 2577,
  );
  assert.equal(sunsetKeys.length, 10);
  const sunsets = {
    ...input,
    version: "0.2.10",
    keys: [...keys, ...sunsetKeys],
    closedEpics: [...input.closedEpics, ...sunsetKeys.map((k: { epic: number }) => k.epic)],
    publicEvidence: [],
  };
  const sunsetCandidate = evaluate(sunsets);
  assert.equal(sunsetCandidate.ready, true);
  assert.match(renderReport(sunsetCandidate), /#2608/);
  for (const issue of [2312, 2453, 2454]) assert.match(renderReport(sunsetCandidate), new RegExp("0.2.11.*#" + issue));
  for (const key of sunsetKeys) {
    assert.equal(
      evaluate({ ...sunsets, closedEpics: sunsets.closedEpics.filter((id: number) => id !== key.epic) }).ready,
      false,
    );
    assert.equal(evaluate({ ...sunsets, keys: sunsets.keys.filter((k: { epic: number }) => k !== key) }).ready, false);
  }
  assert.equal(evaluate({ ...sunsets, mainChecks: ready.mainChecks }).ready, false);
  assert.equal(evaluate({ ...sunsets, apiCheckPassed: false }).ready, false);
  assert.equal(evaluate({ ...sunsets, milestone: { ...sunsets.milestone, onlyReleaseCheck: false } }).ready, false);
  const next = { ...input, version: "0.2.11", milestone: { state: "closed", openIssues: 0 } };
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
 */commits/abc/check-runs*) echo '[{"check_runs":[{"name":"triage","conclusion":"skipped"}]},{"check_runs":[]}]' ;;
 */actions/runs?*head_sha=abc*) echo '[{"workflow_runs":[{"id":42,"name":"CI","path":".github/workflows/ci.yml","conclusion":"success"}]}]' ;;
 */actions/runs/42/jobs*) echo '[{"jobs":[{"name":"check (node 24)","conclusion":"success"}]}]' ;;
 */issues/2152) echo '{"state":"closed"}' ;;
 *) exit 1 ;;
esac`,
  );
  const check = run("release/ready", "patch", "report");
  assert.equal(check.status, 0, check.stderr);
  assert.match(read("report"), /Result: \*\*ready/);
  const github = read("gh");
  write("gh", github.replace('"check_runs":[]', '"check_runs":[{"name":"late failure","conclusion":"failure"}]'));
  assert.equal(run("release/ready", "patch", "late").status, 1);
  assert.match(read("late"), /late failure/);
  write(
    "gh",
    github.replace('"name":"check (node 24)","conclusion":"success"', '"name":"check (node 24)","conclusion":null'),
  );
  assert.equal(run("release/ready", "patch", "pending").status, 1);
  assert.match(read("pending"), /check \(node 24\)/);
  write("gh", github);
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

  write("git", '#!/bin/sh\n[ "$2" = "refs/tags/v0.2.8^{commit}" ] && echo abc');
  write("metrics/scorecard/after-0.2.8.json", read("metrics/scorecard/after-0.2.6.json"));
  for (const file of ["precision/2026-12-19", "precision/recheck-0.2.7", "deadlines/precision", "milestones/0.2.8"]) {
    const path = "metrics/" + file + ".json";
    write(path, readFileSync(path, "utf8"));
  }
  write("verified/v0.2.8.json", read("verified/v0.2.6.json"));
  json("verified/readiness.md.json", {
    ready: true,
    version: "0.2.8",
    epics: [{ key: "tests-tidy-6", status: "usable" }],
  });
  const acceptance = [
    {
      key: "tests-tidy-6",
      ok: true,
      detail: JSON.stringify({ ...timing, site: "https://github.com/velella-sh/ebb/actions/runs/124" }),
    },
  ];
  const reader = { pass: 1, fail: 0 };
  const readers = { typescript: reader, patchedGo: reader, patchedPython: reader };
  json("verified/readers.json", readers);
  json("verified/verification.json", { ok: true, acceptance });
  const candidate = {
    run: "https://github.com/velella-sh/ebb/actions/runs/125",
    acceptance,
    readers,
    dataTag: "data-v2026.12.14",
    tarballSha256: evidence.tarballSha256,
  };
  const recordDepth = () => run("release/record", "0.2.8", "candidate.tgz", "2026.12.14", "report-8", "v0.2.8");
  json("verified/candidate.json", { ...candidate, tarballSha256: "wrong" });
  assert.match(recordDepth().stderr, /Candidate archive differs/);
  json("verified/candidate.json", candidate);
  const recorded = recordDepth();
  assert.equal(recorded.status, 0, recorded.stderr);
  const report = JSON.parse(read("report-8"));
  assert.ok(report.precisionByImporter.some((g: { baseline: unknown }) => g.baseline));
  assert.match(report.decision, /DECISIONS.md#depth-first-roadmap-review/);
  const entry = JSON.parse(read("metrics/growth/releases.json")).items.at(-1).release;
  for (const key of [
    "candidate",
    "verification",
    "precisionByImporter",
    "assets",
    "decision",
    "ciLinks",
    "deadlines",
    "canary",
  ])
    assert.deepEqual(entry[key], report[key]);

  write("git", '#!/bin/sh\n[ "$2" = "refs/tags/v0.2.9^{commit}" ] && echo abc');
  write("metrics/scorecard/after-0.2.9.json", read("metrics/scorecard/after-0.2.6.json"));
  write("verified/v0.2.9.json", read("verified/v0.2.8.json"));
  write("verified/readiness.md.json", read("verified/readiness.md.json").replace("0.2.8", "0.2.9"));
  const files = ["conformance/cpe/vectors.json", "metrics/coverage/products-0.2.9.json"];
  for (const path of files) write(path, readFileSync(path, "utf8"));
  const count = JSON.parse(read(files[0]!)).length;
  const allReaders = {
    ...readers,
    cpe: { typescript: count, go: count, python: count },
  };
  const cases = [
    ...acceptance,
    ...[
      "product-coverage",
      "contracts-and-mcp",
      "static-api",
      "rules/github-actions-archived-actions-rs-cargo",
      "rules/php-package-doctrine-cache-abandoned",
    ].map((key) => ({ key, ok: true })),
  ];
  const recordCoverage = () => run("release/record", "0.2.9", "candidate.tgz", "2026.12.14", "report-9", "v0.2.9");
  json("verified/candidate.json", { ...candidate, readers: allReaders, acceptance: cases });
  assert.match(recordCoverage().stderr, /Missing acceptance/);
  json("verified/verification.json", { ok: true, acceptance: cases });
  assert.match(recordCoverage().stderr, /Incomplete reader/);
  json("verified/readers.json", allReaders);
  const result = recordCoverage();
  assert.equal(result.status, 0, result.stderr);
  const coverage = JSON.parse(read("report-9")).productCoverage;
  assert.equal(coverage.catalog.products, 490);
  assert.deepEqual(coverage, JSON.parse(read("metrics/growth/releases.json")).items.at(-1).release.productCoverage);
});
