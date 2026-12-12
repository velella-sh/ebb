import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { validateRegistryV2 } from "../../src/registry.js";
import { sourcesOf } from "../../src/sources-of.js";
import { stale } from "../../src/stale.js";
import { SOURCE_CHECK_SCHEMA, type SourceReport } from "../../tools/check-sources.js";
import { evidenceChecks, refreshChecks } from "../../tools/review-trail.js";
import { runRuleChecks } from "../../tools/rule-checks/index.js";
import trail from "../../tools/rule-checks/trail.js";
import { generateRuleRecords } from "../../tools/site-data/rules.js";
import { SlugTracker } from "../../tools/site-data/slug.js";

const at = "2026-12-05";
const tool = "ebb-review-trail@a123456";
const registry = validateRegistryV2(await readFile("examples/registry.v2.example.json", "utf8"));

test("review tool distinguishes an observed result from unavailable evidence", () => {
  const rule = structuredClone(registry.rules[0]!);
  rule.sources = [rule.sources[0]!];
  rule.deadline = "2027-01-03";
  const source = rule.sources[0]!;
  const observations = new Map([
    [source.url, { status: 200, finalUrl: source.url, title: null, contentSnippet: "Ends on January 3, 2027." }],
    [`https://web.archive.org/web/20261001000000/${source.url}`, { status: 200, finalUrl: source.url, title: null }],
  ]);
  source.archiveUrl = `https://web.archive.org/web/20261001000000/${source.url}`;
  assert.deepEqual(
    evidenceChecks(rule, { today: at, observations }, tool).map(({ result }) => result),
    ["pass", "pass", "skipped"],
  );
  const exact = `https://web.archive.org/web/20261001122633/${source.url}`;
  source.archiveUrl = exact;
  source.archivedAt = "2026-10-01";
  observations.set(exact, { status: 200, finalUrl: exact, title: null });
  assert.equal(evidenceChecks(rule, { today: at, observations }, tool)[2]?.result, "pass");
  observations.set(exact, {
    status: 200,
    finalUrl: `https://web.archive.org/web/20261002122633/${source.url}`,
    title: null,
  });
  assert.equal(evidenceChecks(rule, { today: at, observations }, tool)[2]?.result, "fail");
  assert.deepEqual(
    evidenceChecks(rule, { today: at }, tool).map(({ result }) => result),
    ["skipped", "skipped", "skipped"],
  );
});

test("weekly reports refresh only explicit evidence about the exact claim", () => {
  const rule = structuredClone(registry.rules[0]!);
  rule.sources = [rule.sources[0]!];
  rule.deadline = "2027-01-03";
  const url = rule.sources[0]!.url;
  const report: SourceReport = {
    schemaVersion: SOURCE_CHECK_SCHEMA,
    checkedAt: at,
    registries: 1,
    rules: 1,
    sources: 1,
    ok: 1,
    stale: [],
    duePromotion: [],
    unreachable: [],
    changed: [],
    blocked: [],
    unrecorded: [],
    reachableSources: [url],
    matchedDates: [{ url, ruleId: rule.id, deadline: rule.deadline }],
  };
  assert.deepEqual(
    evidenceChecks(rule, { today: at, report }, tool).map(({ result }) => result),
    ["pass", "pass", "skipped"],
  );
  rule.deadline = "2027-01-04";
  assert.deepEqual(
    evidenceChecks(rule, { today: at, report }, tool).map(({ result }) => result),
    ["pass", "skipped", "skipped"],
  );
});

test("refresh preserves a fresh equivalent entry and records a changed or old outcome", () => {
  const rule = structuredClone(registry.rules[0]!);
  const old = {
    check: "source-reachable",
    result: "pass",
    at: "2026-12-01",
    tool,
  } as const;
  const older = { ...old, check: "archive-verified", at: "2026-11-25" } as const;
  rule.provenance.checks = [old, older];
  const recent = { ...old, at };
  const replaced = { ...older, at };
  assert.deepEqual(refreshChecks(rule, [recent, replaced], at, 12), [old, replaced]);
  assert.deepEqual(refreshChecks(rule, [{ ...recent, result: "fail" }], at, 12), [
    { ...recent, result: "fail" },
    older,
  ]);
  assert.deepEqual(refreshChecks(rule, [{ ...recent, result: "skipped" }], at, 12), [old, older]);

  const gate = { ...old, tool: "ebb-gates@9" };
  rule.provenance.checks = [gate];
  assert.deepEqual(refreshChecks(rule, [recent], at, 12), [gate]);
  const changed = { ...recent, result: "fail" } as const;
  assert.deepEqual(refreshChecks(rule, [changed], at, 12), [changed, gate]);
  assert.deepEqual(refreshChecks(rule, [{ ...changed, at: "2026-11-25" }], at, 12), [gate]);
});

test("new rules with automated review still need recent evidence checks", async () => {
  const rule = structuredClone(registry.rules[0]!);
  rule.provenance.reviewedAt = at;
  rule.provenance.reviewer = "codex-agent";
  rule.provenance.reviewers = ["codex-agent"];
  rule.provenance.checks = (["schema", "source-reachable", "date-on-source"] as const).map((check) => ({
    check,
    result: "pass",
    at,
    tool,
  }));
  const run = () => trail({ file: "registry/npm.json", rule: { ...rule }, before: undefined }).issues ?? [];
  const checked = await runRuleChecks([{ file: "registry/npm.json", rule: { ...rule }, before: undefined }]);
  assert.ok(checked.issues.some(({ message }) => message.includes("A new rule needs a review by ebb-gates@")));
  assert.equal(run().length, 1);
});

test("the library and site use the same review trail and window", () => {
  const rule = structuredClone(registry.rules[0]!);
  rule.provenance.reviewedAt = "2026-11-01";
  rule.provenance.checks = [{ check: "schema", result: "pass", at, tool }];
  const registries = [{ ...registry, freshness: { maxReviewAgeDays: 30 }, rules: [rule] }];
  const source = sourcesOf(rule.id, { registries });
  const finding = stale({ registries, asOf: at }).stale[0];
  const site = generateRuleRecords(
    [rule],
    SlugTracker.fromFile("tools/site-data/slugs.lock.json"),
    new Map([[rule.ecosystem, 30]]),
  ).get(rule.id);
  for (const result of [source, finding, site]) {
    assert.equal(result?.reviewDue, "2026-12-01");
    assert.deepEqual(result?.checks, rule.provenance.checks);
  }
});
