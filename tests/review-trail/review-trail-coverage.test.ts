import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { RegistryV2Rule } from "../../src/registry.js";
import { SOURCE_CHECK_SCHEMA, type SourceReport } from "../../tools/check-sources.js";
import { evidenceChecks, refreshChecks, writeReviewTrails } from "../../tools/review-trail.js";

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
    await assert.rejects(writeReviewTrails(root, { today, report: report({ checkedAt: "2026-01-01" }) }), /seven days/);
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
