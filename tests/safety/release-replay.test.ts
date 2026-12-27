import assert from "node:assert/strict";
import { test } from "node:test";
import { gateVersion, commonGates } from "../../src/evidence-gates.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { preservesVectors } from "../../tools/safety/canary.js";
import { replayProblems } from "../../tools/safety/release-replay.js";
import trail, { gateTrailIssues } from "../../tools/rule-checks/trail.js";

test("the release replay checks every historical pass and requires new rules to pass", () => {
  const checks = commonGates.map((check) => ({
    check,
    tool: "ebb-gates@5",
    at: "2026-12-01",
    result: "pass" as const,
  }));
  const rule = { provenance: { checks } } as RegistryV2Rule;
  const run = checks.map((c) => ({ entry: { ...c, tool: gateVersion } }));
  assert.deepEqual(replayProblems(rule, true, run), []);
  const regression = run.map(({ entry }) => ({
    entry: { ...entry, result: entry.check === "claim-on-source" ? ("fail" as const) : entry.result },
  }));
  assert.deepEqual(replayProblems(rule, true, regression), ["claim-on-source"]);
  rule.provenance.checks = regression.map(({ entry }) => entry);
  assert.deepEqual(replayProblems(rule, true, regression), []);
  assert.deepEqual(replayProblems(rule, false, regression), ["claim-on-source"]);
  assert.ok(replayProblems(rule, true, run.slice(1)).length);
  rule.provenance.checks[0]!.tool = "other";
  assert.ok(replayProblems(rule, true, run).length);
});
test("additive coverage preserves every old vector, reference, input and verdict", () => {
  const old = { id: "match", spec: ["a"], input: "1.0", expected: { status: "deprecated" } };
  assert.ok(preservesVectors([old], [{ id: "new" }, { ...old, spec: ["a", "b"] }]));
  for (const changed of [
    [],
    [old, old],
    [{ ...old, input: "2.0" }],
    [{ ...old, spec: [] }],
    [{ ...old, expected: { status: "ok" } }],
  ])
    assert.equal(preservesVectors([old], changed), false);
});

test("a new no-match coverage assertion cannot change a verdict", () => {
  const old = { id: "no-match", expected: { status: "ok", matches: [] } };
  assert.ok(preservesVectors([old], [{ ...old, expected: { ...old.expected, coverage: "none" } }]));
  assert.ok(!preservesVectors([old], [{ ...old, expected: { ...old.expected, coverage: "partial" } }]));
});

test("a release keeps an earlier gate review unless today's gates regress on it", () => {
  const rule = {
    id: "npm.package.example.ended",
    sources: [{ accessedAt: "2026-12-01" }],
    provenance: {
      reviewer: "ebb-gates@5",
      reviewedAt: "2026-12-01",
      checks: commonGates.map((check) => ({ check, tool: "ebb-gates@5", at: "2026-12-01", result: "pass" as const })),
    },
  } as unknown as RegistryV2Rule;
  const run = rule.provenance.checks!.map((c) => ({ entry: { ...c, tool: gateVersion, at: "2026-12-27" } }));
  const change = { file: "registry/npm.json", rule: rule as never, before: undefined, release: true };

  assert.deepEqual(gateTrailIssues(change, rule, run), []);
  assert.deepEqual(trail(change as never), {});
  // Outside a release, the current version is still required.
  assert.ok(gateTrailIssues({ ...change, release: false }, rule, run).length);
  assert.ok(trail({ ...change, release: false } as never).issues?.length);

  const regressed = run.map(({ entry }) => ({
    entry: { ...entry, result: entry.check === "claim-on-source" ? ("fail" as const) : entry.result },
  }));
  assert.match(gateTrailIssues(change, rule, regressed)[0]!.message, /claim-on-source/);
  const unreviewed = { ...rule, provenance: { ...rule.provenance, reviewer: "unreviewed" } };
  assert.ok(gateTrailIssues({ ...change, rule: unreviewed as never }, unreviewed, run).length);
});

test("a release accepts the announced before-oldest-line answer and no other verdict change", () => {
  const old = { id: "old", expected: { status: "no-match", matchedRuleIds: [] } };
  const next = { id: "old", expected: { status: "unknown", matchedRuleIds: [], reason: "before-oldest-line" } };
  assert.ok(preservesVectors([old], [next]));
  assert.ok(!preservesVectors([old], [{ ...next, expected: { ...next.expected, reason: "other" } }]));
});
