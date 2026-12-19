import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recent, computeSinceDate } from "../src/recent.js";
import { runCli } from "../src/cli.js";
import { type RegistryV2Rule } from "../src/registry.js";
import { createBundledLoader } from "../src/data/bundled-loader.js";
import { setDataLoader } from "../src/data/load.js";

function createMockRule(partial: Partial<RegistryV2Rule> & { id: string; deadline: string }): RegistryV2Rule {
  return {
    id: partial.id,
    ecosystem: partial.ecosystem ?? "npm",
    purl: partial.purl ?? `pkg:npm/${partial.id}`,
    vers: partial.vers ?? "vers:npm/*",
    event: partial.event ?? "end-of-life",
    title: partial.title ?? `Lifecycle event for ${partial.id}`,
    summary: partial.summary ?? `Summary for ${partial.id}`,
    severity: partial.severity ?? "high",
    deadline: partial.deadline,
    sources: partial.sources ?? [{ title: "Source", url: "https://example.com" }],
    provenance: partial.provenance ?? {
      observedAt: "2026-01-01",
      reviewedAt: "2026-01-01",
      reviewer: "test",
      method: "manual",
    },
    ...(partial.replacement ? { replacement: partial.replacement } : {}),
  };
}

function createMockIo() {
  let stdout = "";
  let stderr = "";
  return {
    io: {
      stdout: {
        write(str: string) {
          stdout += str;
          return true;
        },
      },
      stderr: {
        write(str: string) {
          stderr += str;
          return true;
        },
      },
    },
    get stdout() {
      return stdout;
    },
    get stderr() {
      return stderr;
    },
  };
}

describe("recent: window and calculation", () => {
  const asOf = "2026-11-15";

  it("computes since date correctly for days and months", () => {
    const { span: span30, since: since30 } = computeSinceDate("30d", asOf);
    assert.equal(span30, "30d");
    assert.equal(since30, "2026-10-16");

    const { span: span1m, since: since1m } = computeSinceDate("1m", asOf);
    assert.equal(span1m, "1m");
    assert.equal(since1m, "2026-10-15");
  });

  it("returns empty items when no events fell in window", () => {
    const mockRules: RegistryV2Rule[] = [
      createMockRule({ id: "rule-future", deadline: "2026-12-01" }),
      createMockRule({ id: "rule-way-past", deadline: "2025-01-01" }),
    ];
    const res = recent({ asOf, within: "30d", rules: mockRules });
    assert.equal(res.asOf, asOf);
    assert.equal(res.count, 0);
    assert.deepEqual(res.items, []);
  });

  it("identifies one event and computes daysAgo accurately", () => {
    const mockRules: RegistryV2Rule[] = [
      createMockRule({
        id: "rule-recent-1",
        deadline: "2026-11-10",
        severity: "critical",
        purl: "pkg:npm/test-pkg",
        title: "Test Pkg EOL",
      }),
    ];
    const res = recent({ asOf, within: "30d", rules: mockRules });
    assert.equal(res.count, 1);
    const item = res.items[0]!;
    assert.equal(item.ruleId, "rule-recent-1");
    assert.equal(item.deadline, "2026-11-10");
    assert.equal(item.daysAgo, 5);
    assert.equal(item.severity, "critical");
  });

  it("sorts multiple events by date descending (most recent first), then severity, then ruleId", () => {
    const mockRules: RegistryV2Rule[] = [
      createMockRule({ id: "rule-oldest", deadline: "2026-10-20", severity: "high" }),
      createMockRule({ id: "rule-newest-low", deadline: "2026-11-14", severity: "low" }),
      createMockRule({ id: "rule-newest-high", deadline: "2026-11-14", severity: "critical" }),
      createMockRule({ id: "rule-middle", deadline: "2026-11-01", severity: "medium" }),
    ];
    const res = recent({ asOf, within: "30d", rules: mockRules });
    assert.equal(res.count, 4);
    assert.deepEqual(
      res.items.map((i) => i.ruleId),
      ["rule-newest-high", "rule-newest-low", "rule-middle", "rule-oldest"],
    );
  });
});

describe("recent: CLI execution", () => {
  it("runs ebb recent with fixed as-of and returns valid text and json", async () => {
    const mockText = createMockIo();
    const codeText = await runCli(["recent", "--as-of", "2026-11-15", "--within", "90d"], mockText.io);
    assert.equal(codeText, 0);
    assert.match(mockText.stdout, /Recent deadlines within 90d/);

    const mockJson = createMockIo();
    const codeJson = await runCli(["recent", "--as-of", "2026-11-15", "--within", "90d", "--json"], mockJson.io);
    assert.equal(codeJson, 0);
    const parsed = JSON.parse(mockJson.stdout) as { asOf: string; count: number; items: unknown[] };
    assert.equal(parsed.asOf, "2026-11-15");
    assert.ok(typeof parsed.count === "number");
  });
});

function rule(over: Record<string, unknown>): never {
  return {
    id: "r",
    purl: "pkg:npm/left-pad",
    ecosystem: "npm",
    vers: "vers:npm/<2.0.0",
    event: "end-of-life",
    title: "left-pad EOL",
    severity: "high",
    deadline: "2026-01-10",
    sources: [],
    ...over,
  } as never;
}

describe("recent coverage", () => {
  it("computes since dates for each unit", () => {
    assert.equal(computeSinceDate("2m", "2026-03-15").since, "2026-01-15");
    assert.equal(computeSinceDate("1y", "2026-03-15").since, "2025-03-15");
    assert.equal(computeSinceDate("10d", "2026-03-15").since, "2026-03-05");
    assert.equal(computeSinceDate("2w", "2026-03-15").since, "2026-03-01");
    assert.equal(computeSinceDate(30, "2026-03-15").since, "2026-02-13");
    assert.equal(computeSinceDate(undefined, "2026-03-15").span.length > 0, true);
  });

  it("rejects an invalid asOf", () => {
    assert.throws(() => recent({ asOf: "nope", rules: [] }), /not a date/);
  });

  it("filters, dedupes, sorts and annotates custom rules", () => {
    const rules = [
      rule({ id: "a", deadline: "2026-01-10", severity: "low" }),
      rule({ id: "b", deadline: "2026-01-10", severity: "critical", "x-ruby": { estimated: true } }),
      rule({ id: "c", deadline: "2026-01-10", severity: "critical", "x-estimated": true }),
      rule({ id: "a", deadline: "2026-01-11" }),
      rule({ id: "no-deadline", deadline: undefined }),
      rule({ id: "bad-deadline", deadline: "soon" }),
      rule({ id: "future", deadline: "2027-01-01" }),
      rule({ id: "old", deadline: "2020-01-01" }),
      rule({ id: "eco", ecosystem: "pypi", purl: "pkg:pypi/foo", deadline: "2026-01-12" }),
      rule({
        id: "month",
        deadline: "2026-01-13",
        replacement: "pkg:npm/other",
        provenance: { reviewedAt: "2026-01-01" },
        "x-vendor": { endOfLifeMonth: "2026-01" },
        "x-skip": "string",
        "x-null": null,
      }),
      rule({ id: "tentative", deadline: "2026-01-14", event: "scheduled-end-of-life", tentative: true }),
    ];
    const res = recent({ asOf: "2026-01-20", within: "30d", rules });
    assert.deepEqual(
      res.items.map((i) => i.ruleId),
      ["tentative", "month", "eco", "b", "c", "a"],
    );
    const byId = Object.fromEntries(res.items.map((i) => [i.ruleId, i]));
    assert.equal(byId.b?.estimated, true);
    assert.equal(byId.c?.estimated, true);
    assert.equal(byId.tentative?.estimated, true);
    assert.equal(byId.a?.estimated, false);
    assert.equal(byId.month?.datePrecision, "month");
    assert.equal(byId.month?.replacement, "pkg:npm/other");
    assert.equal(byId.month?.reviewedAt, "2026-01-01");
    assert.equal(byId.a?.reviewedAt, null);
    assert.equal(byId.a?.daysAgo, 10);
    assert.equal(res.count, 6);

    const eco = recent({ asOf: "2026-01-20", within: "30d", rules, ecosystem: [" PyPI ", ""] });
    assert.deepEqual(
      eco.items.map((i) => i.ruleId),
      ["eco"],
    );
  });

  it("filters by purl and version", () => {
    const rules = [
      rule({ id: "lp", deadline: "2026-01-10" }),
      rule({ id: "other", purl: "pkg:npm/other", deadline: "2026-01-10" }),
      rule({ id: "badvers", vers: "garbage", deadline: "2026-01-10" }),
    ];
    const opts = { asOf: "2026-01-20", within: "30d", rules };
    assert.deepEqual(
      recent({ ...opts, purls: ["pkg:npm/left-pad"] }).items.map((i) => i.ruleId),
      ["badvers", "lp"],
    );
    assert.deepEqual(
      recent({ ...opts, purls: ["pkg:npm/left-pad@1.0.0"] }).items.map((i) => i.ruleId),
      ["lp"],
    );
    assert.equal(recent({ ...opts, purls: ["pkg:npm/left-pad@3.0.0"] }).count, 0);
    assert.equal(recent({ ...opts, purls: ["not a purl"] }).count, 0);
    assert.equal(recent({ ...opts, purls: [] }).count, 3);
    const weirdRule = [rule({ id: "weird", purl: "not a purl", deadline: "2026-01-10" })];
    assert.equal(recent({ ...opts, rules: weirdRule, purls: ["not a purl"] }).count, 1);
  });

  it("loads bundled data for ecosystems and for the default scan", () => {
    setDataLoader(createBundledLoader());
    const npm = recent({ asOf: "2030-01-01", within: "20y", ecosystem: "npm" });
    assert.ok(npm.items.every((i) => i.ecosystem.toLowerCase() === "npm"));
    const unknown = recent({ asOf: "2030-01-01", within: "20y", ecosystem: "no-such-eco" });
    assert.equal(unknown.count, 0);
    const all = recent({ asOf: "2030-01-01", within: "20y" });
    assert.ok(all.count >= npm.count);
  });
});
