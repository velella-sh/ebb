import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import { evaluateRuleConsequences } from "../../src/consequences.js";
import { type RegistryV2, type RegistryV2Rule, validateRegistryV2 } from "../../src/registry.js";
import {
  applyFacts,
  BASELINE_PATH,
  collect,
  COVERAGE_PATH,
  coverageReport,
  type DepthBaseline,
  type DepthSelection,
  type Fact,
  RECORDING_PATH,
  REGISTRY_PATH,
  rulesFor,
  SELECTION_PATH,
  selectionDigest,
  URLS,
} from "../../tools/importers/managed-database-depth.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

const json = async <T>(path: string) => JSON.parse(await readFile(resolve(path), "utf8")) as T;
const recorded = async () => collect(replayContext(await readRecording(resolve(RECORDING_PATH))));
const registry = async () => validateRegistryV2(await json(REGISTRY_PATH));
const bare = (value: RegistryV2): RegistryV2 => ({
  ...value,
  rules: value.rules.map(({ consequences: _consequences, ...rule }) => rule as RegistryV2Rule),
});

test("two minors of one major keep their own retirement dates", async () => {
  const { facts } = await recorded();
  const deadline = (key: string) => facts.find((fact) => fact.key === key)!.deadline;
  assert.equal(deadline("aws/14.19"), "2026-10-31");
  assert.equal(deadline("aws/14.21"), "2027-02-28");
});

test("one PostgreSQL major differs by provider, and unannounced dates add nothing", async () => {
  const { facts } = await recorded();
  const of = (key: string) => facts.find((fact) => fact.key === key)!;
  const billing = (key: string) => of(key).milestones.find(({ id }) => id === "extended-billing")?.date;
  assert.deepEqual(["aws/14", "google/14", "azure/14"].map(billing), ["2027-03-01", "2027-02-01", "2027-02-01"]);
  // Cloud SQL and Azure delayed charging for their first extended cohort; enrollment dates are not bills.
  assert.equal(billing("google/12"), "2025-05-01");
  assert.equal(billing("azure/13"), "2026-09-01");
  // Only AWS lets the customer opt out into a forced upgrade; Azure documents none.
  assert.match(of("aws/14").milestones.find(({ id }) => id === "forced-major-upgrade")!.conditional!, /disabled/u);
  assert.equal(
    of("azure/14").milestones.some(({ event }) => event === "forced-upgrade"),
    false,
  );
  assert.deepEqual(of("google/18").milestones, []);
  assert.match(of("google/18").reason!, /no exact calendar day/u);
});

test("unknown enrollment never asserts a charge", async () => {
  const current = await registry();
  const fact = (await recorded()).facts.find(({ key }) => key === "aws/14")!;
  const rule = rulesFor(current.rules, fact)[0]!;
  const status = (asOf: string) =>
    evaluateRuleConsequences(rule, asOf)!.operations.find(({ operation }) => operation === "none")!.status;
  assert.equal(status("2027-02-28"), "available");
  assert.equal(status("2027-03-01"), "uncertain");
});

test("a reworded provider policy keeps the previous snapshot", async () => {
  const recording = await readRecording(resolve(RECORDING_PATH));
  const context = replayContext(recording);
  await assert.rejects(
    collect({
      now: context.now,
      fetchText: async (url, options) => (url === URLS.awsPolicy ? "<p>moved</p>" : context.fetchText(url, options)),
    }),
    /Provider policy .* is missing/u,
  );
});

test("a postponed date revises that milestone alone and keeps its history", async () => {
  const result = await recorded();
  const key = "aws/14";
  const rules = new Set(
    rulesFor((await registry()).rules, result.facts.find((fact) => fact.key === key)!).map(({ id }) => id),
  );
  const moved = result.facts.map(
    (fact): Fact =>
      fact.key !== key
        ? fact
        : {
            ...fact,
            milestones: fact.milestones.map((item) =>
              item.id === "extended-billing" ? { ...item, date: "2027-04-01" } : item,
            ),
          },
  );
  const applied = applyFacts(await registry(), { accessedAt: "2027-01-05", facts: moved });
  assert.deepEqual(new Set(applied.changed), rules);
  const billing = applied.registry.rules
    .find(({ id }) => rules.has(id))!
    .consequences!.find(({ id }) => id === "extended-billing")!;
  assert.match(billing.note!, /Revised 2027-01-05: previously 2027-03-01\./u);
});

test("the recording replays to the checked-in registry and coverage without changes", async () => {
  const selection = await json<DepthSelection>(SELECTION_PATH);
  assert.equal(selection.digest, selectionDigest(selection));
  const current = await registry();
  const result = await recorded();
  assert.deepEqual(applyFacts(current, result).changed, []);
  // A replay over the rules without consequences reaches the same facts again.
  const rebuilt = applyFacts(bare(current), result).registry;
  assert.deepEqual(applyFacts(rebuilt, result).changed, []);
  const baseline = await json<DepthBaseline>(BASELINE_PATH);
  const report = coverageReport(selection, result, current, baseline, true) as unknown as Record<string, unknown>;
  const checkedIn = await json<Record<string, unknown>>(COVERAGE_PATH);
  assert.deepEqual(report.coverage, checkedIn.coverage);
  assert.deepEqual(report.uniqueVerifiedFacts, checkedIn.uniqueVerifiedFacts);
  assert.ok((checkedIn.coverage as { growth: number }).growth > 0);
});
