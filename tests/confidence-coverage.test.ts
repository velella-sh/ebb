import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { validateRegistryV2 } from "../src/registry.js";
import { defaultRuleFiles } from "../src/rule-lint.js";
import { proposeConfidence } from "../tools/confidence-assign.js";
import { confidenceIssues } from "../tools/rule-checks/confidence.js";

test("the proposal covers all registry rules and leaves fields unrelated to confidence untouched", async () => {
  const files = await defaultRuleFiles();
  assert.ok(files.length > 0);
  for (const file of files) {
    const registry = validateRegistryV2(await readFile(file, "utf8"));
    for (const rule of registry.rules) {
      const proposed = proposeConfidence(rule).updated;
      const { confidence, confidenceNote, ...claim } = proposed;
      const { confidence: _level, confidenceNote: _note, ...original } = rule;
      assert.deepEqual(claim, original, rule.id);
      assert.deepEqual(confidenceIssues(file, proposed, true), []);
      assert.ok(confidence, rule.id);
      if (confidence === "tentative") assert.ok(confidenceNote?.trim(), rule.id);
      if (rule.provenance.importer === "npm-deprecated") assert.notEqual(confidence, "confirmed", rule.id);
    }
  }
});
