import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { validateRegistryV2 } from "../src/registry.js";
import { defaultRuleFiles } from "../src/rule-lint.js";
import { confidenceIssues } from "../tools/rule-checks/confidence.js";

test("every bundled rule has explicit confidence supported by its evidence", async () => {
  const files = await defaultRuleFiles();
  assert.ok(files.length > 0);
  const violations = [];
  for (const file of files) {
    for (const rule of validateRegistryV2(await readFile(file, "utf8")).rules) {
      violations.push(...confidenceIssues(file, rule, true).map(({ message }) => `${rule.id}: ${message}`));
    }
  }
  assert.deepEqual(violations, []);
});
