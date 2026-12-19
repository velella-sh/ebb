import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import { auditSuccessors } from "../../tools/rules/successors-audit.js";
import { rule } from "../coverage-report/fixture.js";

function loadRegistryRules(): RegistryV2Rule[] {
  const rules: RegistryV2Rule[] = [];
  for (const file of readdirSync("registry")
    .filter((name) => name.endsWith(".json"))
    .sort()) {
    const document = JSON.parse(readFileSync(join("registry", file), "utf8")) as { rules?: RegistryV2Rule[] };
    if (Array.isArray(document.rules)) rules.push(...document.rules);
  }
  return rules;
}

test("every lifecycle rule in registry/ has structured replacements or noSuccessor", () => {
  const report = auditSuccessors(loadRegistryRules());
  assert.deepEqual(report.missing, []);
});

test("coverage gate flags a fixture rule without replacements or noSuccessor", () => {
  const report = auditSuccessors([rule("missing-successor")]);
  assert.deepEqual(report.missing, [{ ecosystem: "nodejs", ruleId: "missing-successor" }]);
});
