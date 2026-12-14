import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type FixExecutors,
  applyFix,
  diagnose,
  readCatalog,
  recordFix,
  validateCatalog,
} from "../../tools/pipeline/fixes.js";

const catalog = await readCatalog();

test("each catalog entry matches its recorded sample and maps to its action", () => {
  assert.deepEqual(catalog.map(({ action }) => action).sort(), [
    "refresh-selection",
    "reset-cache",
    "source-heal",
    "switch-off",
  ]);
  for (const entry of catalog)
    assert.deepEqual(diagnose(catalog, entry.sample), { failure: entry.id, action: entry.action });
});

test("each action calls exactly its executor and is recorded, and an unknown failure switches the importer off", async () => {
  for (const entry of [...catalog, undefined]) {
    const calls: string[] = [];
    const executors: FixExecutors = {
      refreshSelection: async (i) => void calls.push(`refresh ${i}`),
      healSources: async (i) => void calls.push(`heal ${i}`),
      resetCache: async (i) => void calls.push(`cache ${i}`),
      switchOff: async (i, reason) => void calls.push(`off ${i} ${reason}`),
    };
    const record = await applyFix(catalog, executors, {
      workflow: "importers.yml",
      runId: 5,
      importer: "go-1",
      message: entry?.sample ?? "Segmentation fault, something new",
    });
    assert.equal(calls.length, 1);
    assert.equal(record.failure, entry?.id ?? "unknown");
    if (!entry) assert.deepEqual([record.action, calls], ["switch-off", ["off go-1 unknown failure"]]);
  }
});

test("the catalog is validated and every action edits data or settings only", async () => {
  assert.throws(
    () => validateCatalog([{ id: "x", signature: "(", action: "reset-cache", sample: "" }]),
    /Invalid|regular/i,
  );
  assert.throws(
    () => validateCatalog([{ id: "x", signature: "a", action: "edit-code", sample: "a" }]),
    /Invalid known failure/,
  );
  assert.throws(() => validateCatalog([catalog[0], catalog[0]]), /Invalid known failure/);
  const dir = await mkdtemp(join(tmpdir(), "ebb-fixes-"));
  const path = join(dir, "fixes.json");
  await recordFix({ workflow: "a.yml", runId: 1, importer: "go-1", failure: "x", action: "reset-cache" }, path);
  await recordFix({ workflow: "a.yml", runId: 2, importer: "go-1", failure: "unknown", action: "switch-off" }, path);
  assert.equal((JSON.parse(await readFile(path, "utf8")) as unknown[]).length, 2);
});
