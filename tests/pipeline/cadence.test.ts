import assert from "node:assert/strict";
import test from "node:test";
import { type Cadence, decide, missed } from "../../tools/pipeline/cadence.js";
import type { RunRecord } from "../../tools/pipeline/collect.js";

const run = (workflow: string, startedAt: string, status = "completed"): RunRecord => ({
  workflow,
  runId: 1,
  attempt: 1,
  event: "schedule",
  startedAt,
  status,
  conclusion: status === "completed" ? "success" : null,
  durationSeconds: 60,
  url: "",
});
const now = new Date("2026-12-14T12:00:00Z");
const weekly: Cadence = { workflow: "importers.yml", everyHours: 192 };

test("a fixture missed window dispatches the pipeline", () => {
  assert.deepEqual(missed([run("importers.yml", "2026-12-01T05:43:00Z")], now, [weekly]), ["importers.yml"]);
  assert.deepEqual(missed([run("importers.yml", "2026-12-09T05:43:00Z")], now, [weekly]), []);
  assert.deepEqual(missed([], now, [weekly]), ["importers.yml"]);
});

test("a pipeline still running is not dispatched again", () => {
  assert.equal(decide(weekly, [run("importers.yml", "2026-11-01T00:00:00Z", "in_progress")], now).dispatch, false);
});

test("a step is not dispatched while the step before it has not finished", () => {
  const after: Cadence = { workflow: "promote.yml", everyHours: 24, after: "importers.yml" };
  const runs = [run("importers.yml", "2026-12-14T11:00:00Z", "in_progress")];
  assert.deepEqual(decide(after, runs, now), { dispatch: false, reason: "importers.yml has not finished" });
  assert.deepEqual(decide(after, [run("importers.yml", "2026-12-14T11:00:00Z")], now), { dispatch: true });
});
