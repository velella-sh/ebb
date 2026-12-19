import assert from "node:assert/strict";
import { readFile, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { test, describe } from "node:test";
import { validateRegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { sourcesOf } from "../../src/sources-of.js";
import { stale } from "../../src/stale.js";
import { SOURCE_CHECK_SCHEMA, type SourceReport } from "../../tools/sources/check-sources.js";
import { evidenceChecks, refreshChecks, writeReviewTrails } from "../../tools/rules/review-trail.js";
import { runRuleChecks } from "../../tools/rule-checks/index.js";
import trail from "../../tools/rule-checks/trail.js";
import { generateRuleRecords } from "../../tools/site-data/rules.js";
import { SlugTracker } from "../../tools/site-data/slug.js";
import { tmpdir } from "node:os";
import { join } from "node:path";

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

describe("review trail scenarios", () => {
  const today = "2026-12-05";
  const tool = "review-trail@test";

  async function workspace() {
    const root = await mkdtemp(join(tmpdir(), "ebb-trail-"));
    await mkdir(join(root, "registry"));
    await mkdir(join(root, "cases"));
    await cp("examples/registry.v2.example.json", join(root, "registry", "example.json"));
    const registry = JSON.parse(await readFile(join(root, "registry", "example.json"), "utf8")) as {
      rules: RegistryV2Rule[];
    };
    return { root, registry, ids: registry.rules.map(({ id }) => id) };
  }

  function report(overrides: object = {}): SourceReport {
    return {
      schemaVersion: SOURCE_CHECK_SCHEMA,
      checkedAt: today,
      registries: 1,
      rules: 1,
      sources: 1,
      ...overrides,
    } as SourceReport;
  }

  test("writeReviewTrails validates its inputs", async () => {
    const { root, ids } = await workspace();
    try {
      await assert.rejects(writeReviewTrails(root, { today: "nope" }), /UTC day/);
      await assert.rejects(
        writeReviewTrails(root, { today, report: report({ checkedAt: "2026-01-01" }) }),
        /seven days/,
      );
      await assert.rejects(writeReviewTrails(root, { today, ids: ["missing.rule"] }), /missing/);
      const ok = await writeReviewTrails(root, { today, ids: [ids[0]!], revision: "a123456" });
      assert.ok(ok.changed.length > 0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("writeReviewTrails records case outcomes and writes only on request", async () => {
    const { root, registry } = await workspace();
    try {
      const first = registry.rules[0]!;
      await writeFile(
        join(root, "cases", "example.json"),
        JSON.stringify({
          cases: [
            { purl: first.purl, version: "1.0.0", rules: [first.id] },
            { purl: first.purl, version: "1.0.0", rules: [] },
          ],
        }),
      );
      const before = await readFile(join(root, "registry", "example.json"), "utf8");
      const dry = await writeReviewTrails(root, { today, revision: "a123456" });
      assert.equal(await readFile(join(root, "registry", "example.json"), "utf8"), before);
      assert.ok(dry.failures.some(({ id, checks }) => id === first.id && checks.includes("rule-cases")));

      const written = await writeReviewTrails(root, { today, revision: "a123456", write: true });
      assert.deepEqual(written.changed, ["registry/example.json"]);
      const after = JSON.parse(await readFile(join(root, "registry", "example.json"), "utf8")) as {
        rules: RegistryV2Rule[];
      };
      assert.ok(after.rules[0]!.provenance.checks?.some(({ check }) => check === "schema"));
      const again = await writeReviewTrails(root, { today, revision: "a123456" });
      assert.deepEqual(again.changed, []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("writeReviewTrails reads a source lock and a report, and refreshes checks", async () => {
    const { root, registry } = await workspace();
    try {
      const url = registry.rules[0]!.sources[0]!.url;
      await writeFile(
        join(root, "registry", "sources.lock.json"),
        JSON.stringify({ schemaVersion: "x", sources: { [url]: { status: "ok", checkedAt: today } } }),
      );
      const result = await writeReviewTrails(root, {
        today,
        revision: "a123456",
        refresh: true,
        report: report({ reachableSources: [url] }),
      });
      assert.ok(result.changed.length > 0);
      assert.ok(Object.keys(result.summary).length > 0);

      await writeFile(join(root, "registry", "sources.lock.json"), "{ not json");
      await assert.rejects(writeReviewTrails(root, { today, revision: "a123456" }), SyntaxError);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("writeReviewTrails observes sources live through fetch", async () => {
    const { root } = await workspace();
    const original = globalThis.fetch;
    const seen: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      seen.push(String(input instanceof Request ? input.url : input));
      return new Response("<html>Ends 2020-02-11</html>", { status: 200, headers: { "content-type": "text/html" } });
    }) as typeof fetch;
    try {
      const result = await writeReviewTrails(root, { today, revision: "a123456", live: true });
      assert.ok(seen.length > 0);
      assert.ok(result.changed.length > 0);
    } finally {
      globalThis.fetch = original;
      await rm(root, { recursive: true, force: true });
    }
  });

  test("evidenceChecks reads each report section for the exact claim", () => {
    const url = "https://a.example.com/x";
    const rule = {
      id: "demo.rule",
      deadline: "2027-01-03",
      sources: [{ url, pointer: "/date" }],
      provenance: {},
    } as unknown as RegistryV2Rule;
    const rows = [{ url, ruleIds: ["demo.rule"] }];
    const run = (value: object) => evidenceChecks(rule, { today, report: report(value) }, tool).map((e) => e.result);
    assert.deepEqual(run({ unreachable: rows }), ["fail", "skipped", "skipped"]);
    assert.deepEqual(run({ blocked: rows }), ["skipped", "skipped", "skipped"]);
    assert.equal(run({ "archived-only": rows })[0], "fail");
    assert.equal(run({ changed: rows })[0], "pass");
    assert.equal(run({ unrecorded: rows })[0], "pass");
    assert.equal(
      run({ "date-changed": [{ url, ruleIds: ["demo.rule"], expected: "2027-01-03", pointer: "/date" }] })[1],
      "fail",
    );
    assert.equal(run({ "date-missing": [{ url, ruleIds: ["demo.rule"], deadline: "2027-01-03" }] })[1], "fail");
    assert.equal(
      run({ matchedDates: [{ url, ruleId: "demo.rule", deadline: "2027-01-03", pointer: "/date" }] })[1],
      "pass",
    );
    const stale = { schemaVersion: "x", sources: { [url]: { status: "ok", checkedAt: "2020-01-01" } } };
    assert.equal(evidenceChecks(rule, { today, lock: stale as never }, tool)[0]?.result, "skipped");
    const fresh = { schemaVersion: "x", sources: { [url]: { status: "ok", checkedAt: today } } };
    assert.equal(evidenceChecks(rule, { today, lock: fresh as never }, tool)[0]?.result, "pass");
  });

  test("evidenceChecks judges live observations by pointer, status and archive capture", () => {
    const url = "https://a.example.com/x";
    const rule = {
      id: "demo.rule",
      deadline: "2027-01-03",
      sources: [{ url, pointer: "/date" }],
      provenance: {},
    } as unknown as RegistryV2Rule;
    const obs = (snippet: string, status: number | null = 200) =>
      new Map([[url, { status, finalUrl: url, title: null, contentSnippet: snippet }]]) as never;
    const date = (observations: never) => evidenceChecks(rule, { today, observations }, tool)[1]?.result;
    assert.equal(date(obs('{"date":"2027-01-03"}')), "pass");
    assert.equal(date(obs('{"date":"2028-01-03"}')), "fail");
    assert.equal(date(obs("not json")), "fail");
    assert.equal(evidenceChecks(rule, { today, observations: obs("x", 404) }, tool)[0]?.result, "fail");
    assert.equal(evidenceChecks(rule, { today, observations: obs("x", null) }, tool)[0]?.result, "fail");

    const archiveUrl = `https://web.archive.org/web/20261001122633/${url}`;
    const archived = {
      ...rule,
      sources: [{ url, archiveUrl, archivedAt: "2026-09-30" }],
    } as unknown as RegistryV2Rule;
    const observations = new Map([
      [url, { status: 200, finalUrl: url, title: null }],
      [archiveUrl, { status: 404, finalUrl: null, title: null }],
    ]) as never;
    const archive = (value: RegistryV2Rule) => evidenceChecks(value, { today, observations }, tool)[2]?.result;
    assert.equal(archive(archived), "fail");
    archived.sources[0]!.archivedAt = "2026-10-01";
    assert.equal(archive(archived), "fail");
    const other = "https://web.archive.org/web/20261001122633/https://other.example.org/";
    const mismatch = { ...archived, sources: [{ ...archived.sources[0]!, archiveUrl: other }] };
    assert.equal(archive(mismatch as never), "skipped");
  });

  test("refreshChecks keeps newer, changed and aging results", () => {
    const rule = {
      provenance: {
        checks: [
          { check: "schema", result: "pass", at: "2026-12-01", tool },
          { check: "rule-cases", result: "pass", at: "2026-01-01", tool },
        ],
      },
    } as unknown as RegistryV2Rule;
    const entries = [
      { check: "schema", result: "pass", at: today, tool },
      { check: "rule-cases", result: "pass", at: today, tool },
      { check: "source-reachable", result: "fail", at: today, tool },
      { check: "date-on-source", result: "skipped", at: today, tool },
    ] as never;
    const out = refreshChecks(rule, entries, today, 365);
    assert.equal(out.find(({ check }) => check === "schema")?.at, "2026-12-01");
    assert.equal(out.find(({ check }) => check === "rule-cases")?.at, today);
    assert.ok(out.some(({ check }) => check === "source-reachable"));
    assert.ok(!out.some(({ check }) => check === "date-on-source"));
  });
});
