import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { SupportContextClaim } from "../../src/support-context.js";
import type { Report } from "../../tools/accuracy/compare.js";
import type { DraftDiff } from "../../tools/importers/diff.js";
import { accuracyRegressions } from "../../tools/safety/accuracy.js";
import { quarantine } from "../../tools/safety/anomaly.js";
import { budget, limitFor, policy } from "../../tools/safety/budget.js";
import { readCalendars } from "../../tools/importers/managed-calendars.js";
import { managedCalendarEvidence } from "../../tools/rule-checks/machine/managed.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { caseBreakers, compareCanary } from "../../tools/safety/canary.js";
import { type SafetySummary, renderSafety, verifyPublishedCounts } from "../../tools/safety/summary.js";
import { nextSwitch, type ImporterSwitch } from "../../tools/safety/switches.js";

test("the accuracy gate fails for one lost agreement or one new disagreement, unless accepted", () => {
  const { rows } = JSON.parse(readFileSync("metrics/accuracy/2026-12.json", "utf8")) as Report;
  const index = rows.findIndex(({ outcome }) => outcome === "agree");
  const { product, cycle, field } = rows[index]!;
  const key = `${product} ${cycle} ${field}`;
  const candidate = structuredClone(rows);
  assert.deepEqual(accuracyRegressions(rows, candidate), []);
  candidate[index]!.outcome = "missing in Ebb";
  assert.deepEqual(accuracyRegressions(rows, candidate), [key]);
  assert.deepEqual(accuracyRegressions(rows, candidate, new Set([key])), []);
  const added = { ...candidate[index]!, cycle: "new", outcome: "differ" as const };
  assert.deepEqual(accuracyRegressions(rows, [...rows, added]), [`${product} new ${field}`]);
});

test("per-kind budgets enforce the count and share, in id order across runs", () => {
  assert.equal(limitFor("added", 0), 1);
  assert.equal(limitFor("added", 39), 1);
  assert.equal(limitFor("added", 40), 2);
  assert.equal(limitFor("added", 500), policy.budget.added.count);
  assert.equal(limitFor("changed", 100), 3);
  assert.equal(limitFor("removed", 500), 2);
  const initial = ["14", "02", "01", "06", "03", "05", "04"].map((id) => ({ id }) as RegistryV2Rule);
  const draft: DraftDiff = {
    importer: "fixture",
    ecosystem: "npm",
    added: initial,
    changed: [],
    removed: [],
    unchanged: [],
    acknowledged: [],
    duplicates: [],
  };
  assert.deepEqual(
    budget(draft, 40, { added: "06" }).batch.added.map(({ id }) => id),
    ["14", "01"],
  );
  const applied: string[] = [];
  while (draft.added.length) {
    const { batch, carried } = budget(draft, 40 + applied.length);
    assert.equal(carried.added, draft.added.length - batch.added.length);
    const chosen = new Set(batch.added.map(({ id }) => id));
    applied.push(...chosen);
    draft.added = draft.added.filter(({ id }) => !chosen.has(id));
  }
  assert.deepEqual(applied, initial.map(({ id }) => id).sort());
});

test("the change budget is shared across rules and support claims", () => {
  const claim = (id: string) => ({ id }) as SupportContextClaim;
  const diff: DraftDiff = {
    importer: "fixture",
    ecosystem: "distro",
    added: [{ id: "01" } as RegistryV2Rule],
    changed: [],
    removed: [],
    unchanged: [],
    acknowledged: [],
    duplicates: [],
    supportContext: {
      added: [claim("03"), claim("04")],
      changed: [],
      unchanged: [],
    },
  };
  const result = budget(diff, 40);
  const selected = [...result.batch.added, ...result.supportContext!.added].map(({ id }) => id);
  assert.deepEqual(selected, ["01", "03"]);
  assert.equal(result.carried.added, 1);
});

test("quarantine admits the same source on the second run, carries confirmation, and drops a changed source", () => {
  const spike = ["publisher spike"];
  const first = quarantine(undefined, "a", spike, true);
  assert.equal(first.allow, false);
  assert.deepEqual(first.events, ["held"]);
  const second = quarantine(first.pending, "a", spike, true);
  assert.equal(second.allow, true);
  assert.deepEqual(second.events, ["confirmed"]);
  assert.equal(second.pending?.confirmed, true);
  assert.deepEqual(quarantine(second.pending, "a", spike, false), { events: [], allow: true });
  assert.deepEqual(quarantine(first.pending, "b", [], false), { events: ["dropped"], allow: true });
  for (const prior of [undefined, first.pending, second.pending]) {
    const empty = quarantine(prior, undefined, ["empty source"], false);
    assert.equal(empty.allow, false);
    assert.equal(empty.pending, undefined);
  }
});

test("a moving source confirms only the changes two runs read identically", () => {
  const spike = ["publisher spike"];
  const first = quarantine(undefined, "a", spike, false, { same: "1", moved: "1" });
  const second = quarantine(first.pending, "b", spike, false, { same: "1", moved: "2", fresh: "1" });
  assert.equal(second.allow, true);
  assert.deepEqual([...second.only!], ["same"]);
  assert.deepEqual(second.events, ["confirmed", "held"]);
  const third = quarantine(second.pending, "c", spike, false, { moved: "2", fresh: "1" });
  assert.deepEqual([...third.only!], ["moved", "fresh"]);
  assert.deepEqual(third.events, ["confirmed"]);
  const unrelated = quarantine(first.pending, "b", spike, false, { fresh: "1" });
  assert.deepEqual([unrelated.allow, unrelated.events], [false, ["dropped", "held"]]);
  assert.equal(quarantine(first.pending, undefined, ["source failure"], false, { same: "1" }).allow, false);
});

test("three failures pause an importer, two clean dry runs resume it, and a rollback pauses it immediately", () => {
  const day = "2026-12-08";
  let state: ImporterSwitch | undefined;
  for (let run = 1; run <= 3; run++) {
    state = nextSwitch(state, day, false);
    assert.equal(state.status, run === 3 ? "off" : "on");
  }
  state = nextSwitch(nextSwitch(state, day, true), day, false);
  assert.equal(state.cleanRuns, 0);
  state = nextSwitch(nextSwitch(state, day, true), day, true);
  assert.equal(state.status, "on");
  state = nextSwitch(state, day, true, "revert");
  assert.equal(state.status, "off");
  state = nextSwitch(nextSwitch(state, day, true, "revert"), day, true, "revert");
  assert.equal(state.status, "on");
});

test("a change to a pinned case fails while a touched scan verdict is shown", () => {
  const npm = JSON.parse(readFileSync("registry/npm.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = npm.rules.find(({ id }) => id === "npm.package.request.deprecated");
  assert.ok(rule);
  const query = { purl: "pkg:npm/request", version: "2.88.2" };
  const other = { purl: "pkg:npm/other", version: "1.0.0" };
  const result = compareCanary([rule], [], [{ ...query, rules: [rule.id] }], [query, other], "2026-12-08");
  assert.equal(result.passed, false);
  assert.equal(result.caseChanges.length, 1);
  assert.deepEqual(
    result.scanChanges.map(({ query, allowed }) => ({ query, allowed })),
    [{ query, allowed: true }],
  );
  assert.equal(compareCanary([rule], [], [], [query, other], "2026-12-08").passed, true);
});

test("a verified scheduled vendor addition needs an explicit verdict case", () => {
  const container = JSON.parse(readFileSync("registry/container.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = container.rules.find(({ id }) => id === "container.host-alpine.eol-3.24");
  assert.ok(rule);
  const query = { purl: rule.purl, version: "3.24.0", rules: [] };
  const updated = { ...query, rules: [rule.id] };
  const compare = (candidate: RegistryV2Rule, recorded: (typeof updated)[]) =>
    compareCanary([], [candidate], [query], [], "2026-12-09", new Set(), recorded).passed;
  assert.equal(compare(rule, []), false);
  assert.equal(compare(rule, [updated]), true);
  assert.equal(compare({ ...rule, provenance: { ...rule.provenance, reviewer: "unreviewed" } }, [updated]), false);
});

test("a verified past-dated vendor addition needs an explicit verdict case", () => {
  const npm = JSON.parse(readFileSync("registry/npm.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = npm.rules.find(({ id }) => id === "npm.package.aws-sdk.end-of-support-2");
  const previous = npm.rules.find(({ id }) => id === "npm.package.aws-sdk.deprecated");
  assert.ok(rule && previous);
  const query = { purl: rule.purl, version: "2.1693.0", rules: [previous.id] };
  const updated = { ...query, rules: [previous.id, rule.id] };
  const compare = (recorded: (typeof updated)[]) =>
    compareCanary([previous], [previous, rule], [query], [], "2026-12-21", new Set(), recorded).passed;
  assert.equal(compare([]), false);
  assert.equal(compare([updated]), true);
});

test("a verified end of life with a passed vendor date needs an explicit verdict case", () => {
  const php = JSON.parse(readFileSync("registry/php.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = php.rules.find(({ id }) => id === "php.drupal.end-of-life-10");
  assert.ok(rule);
  const query = { purl: rule.purl, version: "10.6.0", rules: [] };
  const updated = { ...query, rules: [rule.id] };
  const compare = (candidate: RegistryV2Rule, recorded = [updated], date = "2026-12-25") =>
    compareCanary([], [candidate], [query], [], date, new Set(), recorded).passed;
  assert.equal(compare(rule), true);
  assert.equal(compare(rule, []), false);
  assert.equal(compare(rule, [updated], "2026-12-10"), false);
  const { deadline: _, ...undated } = rule;
  assert.equal(compare(undated as RegistryV2Rule), false);
  assert.equal(compare({ ...rule, provenance: { ...rule.provenance, reviewer: "unreviewed" } }), false);
});

test("a confirmed undated end of support needs an explicit verdict case", () => {
  const php = JSON.parse(readFileSync("registry/php.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = php.rules.find(({ id }) => id === "php.wordpress.end-of-support-4.7-7.1");
  assert.ok(rule);
  const query = { purl: rule.purl, version: "4.7.0", rules: [] };
  const updated = { ...query, rules: [rule.id] };
  const compare = (candidate: RegistryV2Rule, recorded = [updated]) =>
    compareCanary([], [candidate], [query], [], "2026-12-29", new Set(), recorded).passed;
  assert.equal(compare(rule), true);
  assert.equal(compare(rule, []), false);
  const { noDeadline: _, ...unstated } = rule;
  assert.equal(compare(unstated as RegistryV2Rule), false);
  assert.equal(compare({ ...rule, provenance: { ...rule.provenance, reviewer: "unreviewed" } }), false);
});

test("a passed rolling policy date needs an explicit verdict case", () => {
  const npm = JSON.parse(readFileSync("registry/npm.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = npm.rules.find(({ id }) => id === "npm.package.eslint.9.support-policy");
  assert.ok(rule);
  const query = { purl: rule.purl, version: "9.0.0", rules: [] };
  const updated = { ...query, rules: [rule.id] };
  const compare = (recorded: (typeof updated)[], date: string) =>
    compareCanary([], [rule], [query], [], date, new Set(), recorded).passed;
  assert.equal(compare([updated], rule.deadline!), true);
  assert.equal(compare([], rule.deadline!), false);
  assert.equal(compare([updated], "2026-08-05"), false);
});

test("a new Cloud SQL deprecation requires a matching future vendor date and preserves earlier findings", async () => {
  const db = JSON.parse(readFileSync("registry/database.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = db.rules.find((r) => r.id === "database.managed.google-cloud-sql-postgresql.13.0.0.deprecated")!;
  const previous = db.rules.find((r) => r.id === "database.google-cloud-sql-postgresql.extended-support-13")!;
  const query = { purl: rule.purl, version: "13.0.0", rules: [previous.id] };
  const updated = { ...query, rules: [previous.id, rule.id] };
  const evidence = managedCalendarEvidence(
    await readCalendars(),
    new Map((await readGateEvidence(".")).captures.map((c) => [c.url, c])),
  );
  const compare = (after: RegistryV2Rule[], recorded = [updated], date = "2026-12-20") =>
    compareCanary([previous], after, [query], [], date, new Set(), recorded, evidence).passed;
  assert.ok(compare([previous, rule]));
  assert.ok(!compare([rule]));
  assert.ok(!compare([previous, rule], []));
  assert.ok(!compare([previous, rule], [updated], "2029-02-01"));
  assert.ok(!compare([previous, { ...rule, deadline: "2029-02-02" }]));
});

test("the committed weekly summary matches the accuracy page and rejects a different figure", () => {
  const summary = JSON.parse(readFileSync("metrics/safety/summary.json", "utf8")) as SafetySummary;
  const page = readFileSync("docs/accuracy.md", "utf8");
  assert.equal(renderSafety(page, summary), page);
  const html = page
    .split("\n")
    .filter((line) => line.startsWith("- "))
    .map((line) => `<li>${line.slice(2)}</li>\n`)
    .join("");
  verifyPublishedCounts(html, summary);
  assert.throws(
    () => verifyPublishedCounts(html.replace("Rollbacks:", "<strong>Rollbacks:</strong>"), summary),
    /Rollbacks/,
  );
  assert.throws(() => verifyPublishedCounts(html, { ...summary, rollbacks: summary.rollbacks + 1 }), /Rollbacks/);
});

test("a successful observation held for confirmation does not pause or re-enable its importer", () => {
  const day = "2026-12-09";
  const prior: ImporterSwitch = { status: "on", reason: "initial", failures: 2, cleanRuns: 0, day };
  assert.deepEqual(nextSwitch(prior, day, undefined), prior);
  assert.equal(nextSwitch(prior, day, false).status, "off");
  const paused: ImporterSwitch = { ...prior, status: "off", reason: "three failed runs", cleanRuns: 1 };
  assert.deepEqual(nextSwitch(paused, day, undefined), paused);
  assert.equal(nextSwitch(paused, day, true).status, "on");
  assert.equal(nextSwitch(prior, day, undefined, "rollback").status, "off");
});

test("the canary accepts a hand-written rule only for a confirmed, passed date that the case records", () => {
  const { rules } = JSON.parse(readFileSync("registry/dotnet.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = rules.find(({ id }) => id === "dotnet.package.microsoft-entityframeworkcore.end-of-support-7.0")!;
  const item = { purl: rule.purl, version: "7.0.20", rules: [] as string[] };
  const recorded = [{ ...item, rules: [rule.id] }];
  const passed = (added: RegistryV2Rule, date: string, cases = recorded) =>
    compareCanary([], [added], [item], [], date, new Set(), cases).passed;
  assert.equal(passed(rule, rule.deadline!), true);
  assert.equal(passed(rule, "2000-01-01"), false);
  assert.equal(passed({ ...rule, confidence: "likely" }, rule.deadline!), false);
  assert.equal(passed({ ...rule, provenance: { ...rule.provenance, checks: [] } }, rule.deadline!), false);
  assert.equal(passed(rule, rule.deadline!, []), false);
});

test("the canary accepts a confirmed, passed removal only for a source rule", () => {
  const { rules } = JSON.parse(readFileSync("registry/java.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = rules.find(({ id }) => id === "java.api.jaxb.removed")!;
  const item = { purl: rule.purl, version: "11.0.0", scope: "source" as const, rules: [] as string[] };
  const passed = (added: RegistryV2Rule) =>
    compareCanary([], [added], [item], [], rule.deadline!, new Set(), [{ ...item, rules: [rule.id] }]).passed;
  assert.equal(passed(rule), true);
  const unscoped: RegistryV2Rule = { ...rule };
  delete unscoped.usageScope;
  const whole = { purl: rule.purl, version: "11.0.0", rules: [] as string[] };
  const recorded = [{ ...whole, rules: [rule.id] }];
  assert.equal(compareCanary([], [unscoped], [whole], [], rule.deadline!, new Set(), recorded).passed, false);
  assert.equal(passed({ ...rule, confidence: "likely" }), false);
});

test("caseBreakers names only the promoted rules that change a reviewed case", () => {
  const rule = {
    id: "a",
    purl: "pkg:npm/a",
    vers: "vers:npm/*",
    ecosystem: "npm",
    event: "deprecated",
  } as RegistryV2Rule;
  const other = { ...rule, id: "b", purl: "pkg:npm/b" };
  const cases = [{ purl: "pkg:npm/a", version: "1.0.0", rules: [] }];
  assert.deepEqual(caseBreakers([], [rule, other], cases, ["a", "b"]), ["a"]);
});

test("a release accepts the case verdicts the tree now records, and nothing else", () => {
  const npm = JSON.parse(readFileSync("registry/npm.json", "utf8")) as { rules: RegistryV2Rule[] };
  const rule = npm.rules.find(({ id }) => id === "npm.package.request.deprecated");
  assert.ok(rule);
  const item = { purl: "pkg:npm/request", version: "2.88.2" };
  const base = [{ ...item, rules: [rule.id] }];
  const passed = (recorded: typeof base, release: boolean) =>
    compareCanary([rule], [], base, [], "2026-12-29", new Set(), recorded, undefined, release).passed;
  assert.equal(passed([{ ...item, rules: [] }], true), true);
  assert.equal(passed([], true), true);
  assert.equal(passed(base, true), false);
  assert.equal(passed([{ ...item, rules: [] }], false), false);
});
