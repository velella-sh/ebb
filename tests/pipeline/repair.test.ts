import assert from "node:assert/strict";
import test from "node:test";
import type { FixExecutors } from "../../tools/pipeline/fixes.js";
import { importerOf, repair } from "../../tools/pipeline/repair.js";
import type { FailedJob } from "../../tools/pipeline/rerun.js";

const harness = (jobs: FailedJob[]) => {
  const calls: string[] = [];
  const client = {
    failedJobs: async () => jobs,
    rerunFailedJobs: async (id: number) => void calls.push(`rerun ${id}`),
    sleep: async () => {},
  };
  const executors: FixExecutors = {
    refreshSelection: async (i) => void calls.push(`refresh ${i}`),
    healSources: async (i) => void calls.push(`heal ${i}`),
    resetCache: async (i) => void calls.push(`cache ${i}`),
    switchOff: async (i, r) => void calls.push(`off ${i} ${r}`),
  };
  return { client, executors, calls };
};
const job = (message: string): FailedJob => ({ name: "draft (go-2)", step: "Draft rules from the source", message });
const run = { workflow: "importers.yml", runId: 9, attempt: 1 };

test("a transient failure is rerun without any fix", async () => {
  const h = harness([job("fetch failed ECONNRESET")]);
  const result = await repair(h.client, h.executors, run);
  assert.deepEqual([result.outcome, h.calls, result.records], ["rerun", ["rerun 9"], []]);
});

test("a known failure gets its action, a record, and a rerun", async () => {
  const h = harness([job("Error: checkpoint key does not match the selection; cache is stale")]);
  const result = await repair(h.client, h.executors, run);
  assert.deepEqual(h.calls, ["cache go-2", "rerun 9"]);
  assert.deepEqual(
    result.records.map(({ failure, action }) => [failure, action]),
    [["stale-cache-key", "reset-cache"]],
  );
});

test("an unknown importer failure switches the importer off and is not rerun", async () => {
  const h = harness([job("TypeError: something new")]);
  const result = await repair(h.client, h.executors, run);
  assert.deepEqual(h.calls, ["off go-2 unknown failure"]);
  assert.equal(result.records[0]?.action, "switch-off");
});

test("a failure in a gate job is left alone and later attempts stop", async () => {
  const gate = harness([{ name: "gates", step: "Run gates", message: "stale cache" }]);
  assert.equal((await repair(gate.client, gate.executors, run)).outcome, "none");
  assert.deepEqual(gate.calls, []);
  const late = harness([job("fetch failed ECONNRESET")]);
  assert.equal((await repair(late.client, late.executors, { ...run, attempt: 3 })).outcome, "none");
  assert.equal(importerOf(job("x")), "go-2");
  assert.equal(importerOf({ name: "test", step: "", message: "" }), undefined);
});

test("one importer's failure leaves every other importer's outcome intact", async () => {
  const other = (name: string, message: string): FailedJob => ({ ...job(message), name: `draft (${name})` });
  const h = harness([
    other("rust-2", "TypeError: something new"),
    other("cpp-1", "GET https://cmake.org failed: fetch failed"),
    other("php-1", "checkpoint key does not match"),
  ]);
  h.executors.switchOff = async () => {
    throw new Error("pull request already exists");
  };
  const result = await repair(h.client, h.executors, run);
  assert.deepEqual(h.calls, ["cache php-1", "rerun 9"]);
  assert.deepEqual(result.errors, ["rust-2: pull request already exists"]);
  assert.deepEqual(
    result.records.map(({ importer }) => importer),
    ["php-1"],
  );
});
