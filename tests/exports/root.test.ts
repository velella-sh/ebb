import assert from "node:assert/strict";
import { test } from "node:test";
import * as root from "../../src/index.js";
import {
  type CheckAllEntry,
  type CheckAllError,
  type CheckAllErrorCode,
  type CheckAllItem,
  type CheckAllResult,
  type CheckAllSummary,
  type CheckEvent,
  type CheckMatch,
  type CheckResult,
  type CheckStatus,
  type EbbErrorCode,
  type EvidenceSource,
  type ReplacementItem,
  type ReplacementKind,
  type Result,
  type ResultEvent,
  type ResultMatch,
  type ResultStatus,
  type Rule,
  type RuleEvent,
  type RulesForOptions,
  check,
  checkAll,
  createEbb,
  optimizeSupport,
  upgradePaths,
  decisionDiff,
  preload,
  recent,
  replacementFor,
  replacementsFor,
  rulesFor,
} from "../../src/index.js";

test("root entry exports only the public functions at runtime", () => {
  assert.deepEqual(Object.keys(root).sort(), [
    "asOf",
    "check",
    "checkAll",
    "createEbb",
    "decisionDiff",
    "optimizeSupport",
    "preload",
    "recent",
    "replacementFor",
    "replacementsFor",
    "rulesFor",
    "sourcesOf",
    "stale",
    "supportedVersions",
    "timeline",
    "toICal",
    "upcoming",
    "upgradePaths",
  ]);
});

test("root exports evaluate components and expose the public types", () => {
  const checked: CheckResult = check("pkg:npm/request", "2.88.2");
  const asResult: Result = checked;
  const status: CheckStatus = asResult.status;
  const firstMatch: CheckMatch | undefined = asResult.matches[0];
  const event: CheckEvent | undefined = firstMatch?.event;
  const source: EvidenceSource | undefined = firstMatch?.sources[0];
  assert.equal(status, "deprecated");
  assert.equal(event, "deprecated");
  assert.ok(source?.url.startsWith("https://"));

  const items: CheckAllItem[] = [
    { purl: "pkg:npm/request", version: "2.88.2" },
    { purl: "pkg:", version: "1.0.0" },
  ];
  const batch: CheckAllResult = checkAll(items);
  const entry0: CheckAllEntry | undefined = batch.results[0];
  const entry1: CheckAllEntry | undefined = batch.results[1];
  const summary: CheckAllSummary = batch.summary;
  assert.equal(summary.total, 2);
  assert.equal(summary.errors, 1);
  assert.ok(entry0 && entry0.status !== "error");
  assert.ok(entry1 && entry1.status === "error");
  const errEntry: CheckAllError = entry1;
  const errCode: CheckAllErrorCode = errEntry.code;
  const baseCode: EbbErrorCode = "invalid-purl";
  assert.equal(errCode, baseCode);

  const options: RulesForOptions = { event: "deprecated" satisfies RuleEvent };
  const rules: Rule[] = rulesFor("pkg:npm/request", options);
  assert.ok(rules.length > 0);
  const ruleEvent: RuleEvent = rules[0]!.event;
  assert.equal(ruleEvent, "deprecated");

  const replacement = replacementFor("pkg:npm/node-sass", "9.0.0");
  assert.equal(replacement, "pkg:npm/sass");

  const replacements: ReplacementItem[] = replacementsFor("pkg:npm/node-sass", "9.0.0");
  assert.equal(replacements.length, 1);
  const repKind: ReplacementKind = replacements[0]!.kind;
  assert.equal(repKind, "successor");

  const sources = root.sourcesOf("npm.package.request.deprecated");
  assert.equal(sources.ruleId, "npm.package.request.deprecated");
  assert.ok(sources.sources.length > 0);
  assert.equal(sources.reviewer, "claude-agent");

  assert.equal(typeof root.toICal, "function");
  assert.match(root.toICal({ rules: [], asOf: "2026-01-01", stamp: "2026-01-01" }), /BEGIN:VCALENDAR\r\n/);

  const scoped = createEbb({ ecosystems: ["npm"] });
  assert.equal(scoped.check("pkg:npm/request", "2.88.2").status, "deprecated");
  const optimized = optimizeSupport({
    asOf: "2026-12-22",
    minDays: 730,
    components: [
      {
        purl: "pkg:generic/app",
        versions: ["1.0.0"],
        windows: { "1.0.0": [{ from: "2026-12-22", to: "2029-03-12" }] },
      },
    ],
    tables: [],
  });
  assert.equal(optimized.schemaVersion, "ebb.support-optimizer.v1");
  assert.equal(optimized.best?.guaranteedDays, 812);
  assert.equal(typeof preload, "function");
  assert.equal(typeof upgradePaths, "function");
  assert.equal(typeof decisionDiff, "function");
  assert.equal(typeof recent, "function");

  // Compile-time assertions that result alias types stay identical to check aliases.
  const _resultStatus: ResultStatus = status;
  const _resultMatch: ResultMatch | undefined = firstMatch;
  const _resultEvent: ResultEvent | undefined = event;
  assert.equal(_resultStatus, "deprecated");
  assert.ok(_resultMatch);
  assert.equal(_resultEvent, "deprecated");
});
