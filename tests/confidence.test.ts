import assert from "node:assert/strict";
import { test } from "node:test";
import { confidenceOf, isOfficialSource } from "../src/confidence.js";
import { authorityTool, evidenceGateNames, gateVersion, previousGateVersions } from "../src/evidence-gates.js";
import { readFile } from "node:fs/promises";
import { validateRegistryV2 } from "../src/registry.js";
import { defaultRuleFiles } from "../src/rule-lint.js";
import { confidenceIssues } from "../tools/rule-checks/confidence.js";

test("confidence uses a complete gate run and its recorded source authority", () => {
  const at = "2026-12-08";
  const checks = evidenceGateNames({}).map((check) => ({ check, result: "pass", at, tool: gateVersion }));
  const rule = (authority: string, entries = checks) => ({
    provenance: {
      method: "imported",
      checks: [...entries, { check: "claim-on-source", result: authority, at, tool: authorityTool }],
    },
  });
  assert.equal(confidenceOf(rule("pass")), "confirmed");
  const previous = checks.map((entry) => ({ ...entry, tool: "ebb-gates@23" }));
  assert.equal(confidenceOf(rule("pass", previous)), "confirmed");
  for (const tool of ["ebb-gates@28", "ebb-gates@29", "ebb-gates@30", "ebb-gates@31"]) {
    const previousRun = checks.map((entry) => ({ ...entry, tool }));
    assert.equal(confidenceOf(rule("pass", previousRun)), "confirmed");
  }
  assert.equal(confidenceOf(rule("skipped")), "likely");
  assert.equal(confidenceOf(rule("fail")), "tentative");
  assert.equal(confidenceOf(rule("pass", checks.slice(1))), "tentative");
  assert.equal(confidenceOf({ ...rule("pass"), deadline: at }), "tentative");
  assert.equal(confidenceOf({ ...rule("fail"), confidence: "confirmed" }), "tentative");
  assert.equal(confidenceOf(rule("pass", [...checks, { ...checks[0]!, at: "2026-12-09" }])), "tentative");
});

test("every earlier gate release keeps the authority it was recorded with", () => {
  const at = "2026-12-08";
  for (const tool of [gateVersion, ...previousGateVersions]) {
    const release = Math.min(Number(tool.split("@")[1]), 15);
    const checks = evidenceGateNames({}).map((check) => ({ check, result: "pass", at, tool }));
    const authority = { check: "claim-on-source", result: "pass", at, tool: `ebb-gates-authority@${release}` };
    assert.equal(confidenceOf({ provenance: { checks: [...checks, authority] } }), "confirmed", tool);
  }
});

// The lint below tolerates a tentative result from an older reviewer, so it cannot see a reader regression.
test("rules reviewed by a gate release derive the confidence they store", async () => {
  const violations = [];
  for (const file of await defaultRuleFiles()) {
    for (const rule of validateRegistryV2(await readFile(file, "utf8")).rules) {
      if (!rule.provenance.reviewer?.startsWith("ebb-gates@")) continue;
      if (confidenceOf(rule) !== rule.confidence) violations.push(rule.id);
    }
  }
  assert.deepEqual(violations, []);
});

test("older rules keep explicit confidence and never gain it from the review method", () => {
  assert.equal(confidenceOf({ confidence: "confirmed" }), "confirmed");
  assert.equal(confidenceOf({ confidence: "likely" }), "likely");
  assert.equal(confidenceOf({ confidence: "tentative" }), "tentative");
  assert.equal(confidenceOf({ provenance: { method: "manual", reviewedAt: "2026-12-08" } }), "tentative");
});

test("known aggregators and invalid URLs are not primary sources", () => {
  assert.equal(isOfficialSource("https://nodejs.org/schedule"), true);
  assert.equal(isOfficialSource({ url: "https://mirror.endoflife.date/api" }), false);
  assert.equal(isOfficialSource(""), false);
  assert.equal(isOfficialSource("not a URL"), false);
});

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
