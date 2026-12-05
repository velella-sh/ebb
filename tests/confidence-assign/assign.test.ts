import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { validateRegistryV2 } from "../../src/registry.js";
import { assignConfidence, proposeConfidence } from "../../tools/confidence-assign.js";

test("the assignment drops unsupported levels, confirms full evidence, and preserves authored notes", async () => {
  const registry = validateRegistryV2(await readFile("registry/nodejs.json", "utf8"));
  const original = registry.rules.find(({ id }) => id === "nodejs.runtime.eol-20");
  assert.ok(original);
  const { confidence: _confidence, confidenceNote: _note, ...rule } = original;

  const sources = [
    { ...rule.sources[0]!, url: "https://nodejs.org/schedule", pointer: "/releases/20/eol" },
    { ...rule.sources[0]!, url: "https://nodejs.org/releases" },
  ];
  const evidenced = { ...rule, sources, provenance: { ...rule.provenance, reviewers: ["maintainer"] } };
  assert.equal(proposeConfidence(evidenced).updated.confidence, "confirmed");

  const unverified = { ...evidenced, sources: [{ ...sources[0], pointer: undefined }] };
  // Drop the property so the synthetic record matches JSON input.
  const unverifiedRule = validateRegistryV2(JSON.stringify({ ...registry, rules: [unverified] })).rules[0]!;
  const downgrade = proposeConfidence(unverifiedRule);
  assert.equal(downgrade.current, "confirmed");
  assert.equal(downgrade.updated.confidence, "likely");
  assert.match(downgrade.updated.confidenceNote ?? "", /no second official document/);

  const tentative = { ...evidenced, confidence: "tentative", confidenceNote: "Existing caveat." } as const;
  assert.equal(proposeConfidence(tentative).updated, tentative);
  assert.equal(proposeConfidence(tentative, true).updated.confidence, "confirmed");

  const directory = await mkdtemp(join(tmpdir(), "ebb-confidence-"));
  try {
    const file = join(directory, "nodejs.json");
    await writeFile(file, JSON.stringify({ ...registry, rules: [{ ...unverifiedRule, confidence: "confirmed" }] }));
    const before = await assignConfidence([file], { check: true });
    assert.match(before.violations[0] ?? "", /exceeds likely/);
    const run = await assignConfidence([file], { write: true });
    assert.equal(run.changed, 1);
    assert.match(run.table, /confirmed \| likely/);
    assert.deepEqual((await assignConfidence([file], { check: true })).violations, []);
    assert.deepEqual(validateRegistryV2(await readFile(file, "utf8")).rules, [
      proposeConfidence({ ...unverifiedRule, confidence: "confirmed" }).updated,
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
