import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("the importer runs metric ranks sources by time and names every failure cause", async () => {
  const report = JSON.parse(await readFile("metrics/importers/2026-12-25.json", "utf8")) as {
    runs: unknown[];
    sources: { source: string; medianSeconds: number }[];
    failures: { source: string; cause: string; detail: string }[];
  };
  assert.equal(report.runs.length, 6);
  const times = report.sources.map(({ medianSeconds }) => medianSeconds);
  assert.deepEqual(
    times,
    [...times].sort((a, b) => b - a),
  );
  for (const failure of report.failures) assert.ok(failure.source && failure.cause && failure.detail);
});
