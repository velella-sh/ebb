import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { validateRegistryV2 } from "../../src/registry.js";
import { assignConfidence, proposeConfidence } from "../../tools/confidence-assign.js";
import { gateVersion } from "../../tools/rule-checks/gates.js";

test("assignment writes gate confidence and preserves authored notes", async (context) => {
  const registry = validateRegistryV2(await readFile("registry/go.json", "utf8"));
  const promoted = registry.rules.find(({ provenance }) => provenance.reviewer === gateVersion);
  assert.ok(promoted);
  const old = { ...promoted, confidence: "likely" as const, confidenceNote: "Existing evidence note." };
  assert.deepEqual(proposeConfidence(old).updated, { ...old, confidence: "confirmed" });
  const unverified = { ...old, confidence: "confirmed" as const, provenance: { ...old.provenance, checks: [] } };
  const expected = { ...unverified, confidence: "tentative" };

  const directory = await mkdtemp(join(tmpdir(), "ebb-confidence-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "go.json");
  await writeFile(file, JSON.stringify({ ...registry, rules: [unverified] }));
  assert.match((await assignConfidence([file], { check: true })).violations[0] ?? "", /tentative/);
  const run = await assignConfidence([file], { write: true });
  assert.equal(run.changed, 1);
  assert.match(run.table, /confirmed \| tentative/);
  assert.deepEqual((await assignConfidence([file], { check: true })).violations, []);
  assert.deepEqual(validateRegistryV2(await readFile(file, "utf8")).rules, [expected]);
});
