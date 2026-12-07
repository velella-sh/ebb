import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createBundledLoader } from "../src/data/bundled-loader.js";
import { setDataLoader } from "../src/data/load.js";
import { computeSinceDate, recent } from "../src/recent.js";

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
