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
