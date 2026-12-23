import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  gpuCompatibilityImporter,
  parseNvidiaMinorCompatibility,
  parseTensorflowConfigurations,
  withoutContradictions,
} from "../../tools/importers/gpu-compatibility.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { readGpuCompatibilitySelection } from "../../tools/importers/selection/gpu-compatibility.js";

const recording = "tests/importers/recordings/gpu-compatibility/fixture.json";

async function replay() {
  const importer = gpuCompatibilityImporter();
  return importer.import(replayContext(await readRecording(recording)));
}

test("replay reproduces the checked-in table, pinned inputs and coverage denominator", async () => {
  const [first, second, selection, recorded] = await Promise.all([
    replay(),
    replay(),
    readGpuCompatibilitySelection(),
    readRecording(recording),
  ]);
  const table = JSON.parse(await readFile("registry/tables/gpu-compatibility.compat.json", "utf8"));
  assert.deepEqual(first.table, table);
  assert.deepEqual(second.table, first.table);
  assert.deepEqual(table.rows.map((row: { id: string }) => row.id).sort(), selection.baseline.eligibleKeys);
  assert.equal(selection.baseline.coverageDenominator, table.rows.length);
  assert.deepEqual(
    recorded.responses.map(({ body }) => createHash("sha256").update(body!).digest("hex")),
    selection.inputs.map(({ sha256 }) => sha256),
  );
});

test("vague tested rows stay unresolved and contradictory claims are dropped", () => {
  const markdown = `## Tested build configurations
### Linux
#### GPU
<table><tr><th>Version</th><th>cuDNN</th><th>CUDA</th></tr>
<tr><td>tensorflow-2.0.0</td><td>7.4</td><td>10.0</td></tr>
<tr><td>tensorflow-1.0.0</td><td>&gt;= 5.1</td><td>8</td></tr></table>`;
  const parsed = parseTensorflowConfigurations(markdown, "2026-12-23");
  assert.equal(parsed.rows.length, 1);
  assert.equal(parsed.unresolved.length, 1);
  const row = parsed.rows[0]!;
  const conflicting = withoutContradictions([row, { ...row, requires: [row.requires[0]!] }]);
  assert.equal(conflicting.rows.length, 0);
  assert.equal(conflicting.unresolved.length, 1);
});

test("the 11.x family uses the exact per-OS drivers stated beside the table", () => {
  const html = `<tr><td>CUDA 11.x</td><td>&gt;= 450</td></tr><p>450.80.02 (Linux) / 452.39 (Windows)</p>`;
  assert.deepEqual(
    parseNvidiaMinorCompatibility(html, "2026-12-23").map((row) => row.requires[0]!.vers),
    ["vers:intdot/>=450.80.02", "vers:intdot/>=452.39"],
  );
});

test("a partial source page fails the import instead of replacing the snapshot", async () => {
  const fixture = await readRecording(recording);
  const partial = {
    ...fixture,
    responses: fixture.responses.map((response, i) => (i ? response : { ...response, body: "" })),
  };
  await assert.rejects(gpuCompatibilityImporter().import(replayContext(partial)), /no expected table/u);
});
