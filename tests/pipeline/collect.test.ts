import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { collect, inventory, mergeMonth, normalizeRun, readMonths, writeMonths } from "../../tools/pipeline/collect.js";
import { summarize } from "../../tools/importers/kit/summary.js";

const api = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  run_attempt: 1,
  event: "schedule",
  run_started_at: "2026-12-13T05:43:00Z",
  updated_at: "2026-12-13T05:55:30Z",
  status: "completed",
  conclusion: "success",
  html_url: `https://github.com/velella-sh/ebb/actions/runs/${id}`,
  ...extra,
});

test("a run records status, duration, attempts and conclusion, and skips non-scheduled events", () => {
  const record = normalizeRun("importers.yml", api(7, { run_attempt: 2, conclusion: "failure" }));
  assert.deepEqual(record, {
    workflow: "importers.yml",
    runId: 7,
    attempt: 2,
    event: "schedule",
    startedAt: "2026-12-13T05:43:00.000Z",
    status: "completed",
    conclusion: "failure",
    durationSeconds: 750,
    url: "https://github.com/velella-sh/ebb/actions/runs/7",
  });
  assert.equal(normalizeRun("ci.yml", api(8, { event: "push" })), undefined);
  assert.throws(() => normalizeRun("ci.yml", { event: "schedule" }), /unexpected shape/);
});

test("a day of runs is written to one file per month and rewriting does not duplicate", async () => {
  const importer = summarize(
    { importer: "go-1", ecosystem: "go", observedAt: "2026-12-13T05:43:00Z", rules: [], notes: [] },
    { requests: 3, bytes: 90 },
  );
  const client = {
    listRuns: async (workflow: string) =>
      workflow === "importers.yml"
        ? [api(1), api(2, { run_started_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:01:00Z" })]
        : [],
    importerSummaries: async (id: number) => (id === 1 ? [importer] : []),
  };
  const records = await collect(client, ["importers.yml", "sources.yml"], "2026-12-12");
  assert.equal(records.length, 2);
  assert.equal(records[0]?.importers?.[0]?.requests, 3);
  const dir = await mkdtemp(join(tmpdir(), "ebb-pipeline-"));
  await writeMonths(dir, records);
  await writeMonths(dir, records);
  assert.deepEqual((await readdir(dir)).sort(), ["2026-12.json", "2027-01.json"]);
  assert.equal((await readMonths(dir)).length, 2);
  assert.ok(!(await readFile(join(dir, "2026-12.json"), "utf8")).includes("log"));
});

test("a newer record for the same run replaces the old one", () => {
  const first = normalizeRun("a.yml", api(1, { status: "in_progress", conclusion: null }))!;
  const second = normalizeRun("a.yml", api(1))!;
  const merged = mergeMonth({ month: "2026-12", runs: [first] }, "2026-12", [second]);
  assert.equal(merged.runs.length, 1);
  assert.equal(merged.runs[0]?.status, "completed");
});

test("the inventory lists every workflow file", async () => {
  const names = await inventory();
  assert.ok(names.includes("importers.yml") && names.includes("pipeline-health.yml"));
});
