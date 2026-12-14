import assert from "node:assert/strict";
import test from "node:test";
import type { RunRecord } from "../../tools/pipeline/collect.js";
import { end, insertSummary, renderSummary, start, summarizeWeek } from "../../tools/pipeline/report.js";

const run = (workflow: string, day: string, conclusion: string, attempt = 1, durationSeconds = 100): RunRecord => ({
  workflow,
  runId: Math.floor(Math.random() * 1e6),
  attempt,
  event: "schedule",
  startedAt: `2026-12-${day}T05:00:00.000Z`,
  status: "completed",
  conclusion,
  durationSeconds,
  url: "",
});

test("the weekly summary counts success, reruns, fixes and switched-off importers", () => {
  const summary = summarizeWeek(
    [
      run("a.yml", "13", "success"),
      run("a.yml", "12", "failure", 2, 300),
      run("a.yml", "01", "failure"),
      run("b.yml", "10", "success"),
    ],
    [{ workflow: "a.yml", runId: 1, importer: "go-1", failure: "stale-cache-key", action: "reset-cache" }],
    [{ importer: "terraform-1", reason: "three failed runs" }],
    new Date("2026-12-14T00:00:00Z"),
  );
  assert.deepEqual(summary.pipelines, [
    { workflow: "a.yml", runs: 2, successRate: 50, reruns: 1, medianSeconds: 300 },
    { workflow: "b.yml", runs: 1, successRate: 100, reruns: 0, medianSeconds: 100 },
  ]);
  const text = renderSummary(summary);
  assert.match(text, /\| a\.yml \| 2 \| 50% \| 1 \| 300 \|/);
  assert.match(text, /Automatic fixes this week: 1\./);
  assert.match(text, /`terraform-1`: three failed runs/);
});

test("the summary replaces its block on the data releases page and leaves the rest alone", () => {
  const page = "# Releases\n\nIntro.\n";
  const once = insertSummary(page, "first");
  assert.equal(insertSummary(once, "second"), `# Releases\n\nIntro.\n\n${start}\nsecond\n${end}\n`);
  assert.throws(() => insertSummary(`${end}\n${start}`, "x"), /unbalanced/);
});
