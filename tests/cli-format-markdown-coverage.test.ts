import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatCheckAllMarkdown,
  formatCheckMarkdown,
  formatForecastMarkdown,
  formatRecentMarkdown,
  formatReplacementMarkdown,
  formatRulesMarkdown,
  formatStaleMarkdown,
  formatUpcomingMarkdown,
} from "../src/cli/format/markdown.js";

const dataStatus = {
  source: "bundled",
  version: "1.2.3",
  ageDays: 40,
  reviewedThrough: "2026-01-01",
  stale: true,
  staleAfterDays: 30,
} as never;
const freshStatus = { ...(dataStatus as object), stale: false } as never;

const match = {
  ruleId: "npm-request",
  event: "deprecated",
  date: "2020-02-11",
  confidence: "high",
  daysLeft: 12,
  replacement: "pkg:npm/got",
  sources: [{ url: "https://example.com/src" }],
};

describe("markdown formatters coverage", () => {
  it("formats an ok check with and without data status", () => {
    const plain = formatCheckMarkdown("pkg:npm/a", "1", { status: "ok", matches: [] } as never);
    assert.match(plain, /is supported/);
    assert.doesNotMatch(plain, /Lifecycle data/);
    const stale = formatCheckMarkdown("pkg:npm/a", "1", { status: "ok", matches: [] } as never, { dataStatus });
    assert.match(stale, /Warning/);
    const fresh = formatCheckMarkdown("pkg:npm/a", "1", { status: "ok", matches: [] } as never, {
      dataStatus: freshStatus,
    });
    assert.match(fresh, /Lifecycle data: bundled/);
    assert.doesNotMatch(fresh, /Warning/);
  });

  it("formats findings, sparse matches and sources", () => {
    const out = formatCheckMarkdown(
      "pkg:npm/a",
      "1",
      {
        status: "deprecated",
        matches: [match, { ruleId: "no-url-rule", event: "end-of-life", daysLeft: null }],
      } as never,
      { dataStatus },
    );
    assert.match(out, /deprecated/);
    assert.match(out, /\(2020-02-11\)/);
    assert.match(out, /12 days/);
    assert.match(out, /<https:\/\/example.com\/src>/);
    assert.match(out, /Warning/);
    const noStatus = formatCheckMarkdown("pkg:npm/a", "1", {
      status: "weird",
      matches: [{ ruleId: "x", event: "e" }],
    } as never);
    assert.match(noStatus, /❌ weird/);
    const fresh = formatCheckMarkdown("pkg:npm/a", "1", { status: "scheduled", matches: [match] } as never, {
      dataStatus: freshStatus,
    });
    assert.match(fresh, /⚠️ scheduled/);
    assert.doesNotMatch(fresh, /Warning/);
  });

  it("formats every status label", () => {
    for (const s of ["unsupported", "end-of-life", "removed"]) {
      const out = formatCheckMarkdown("pkg:npm/a", "1", { status: s, matches: [match] } as never);
      assert.match(out, new RegExp(`❌ ${s}`));
    }
  });

  it("formats check-all summaries", () => {
    const summary = {
      total: 7,
      errors: 1,
      byStatus: { ok: 1, scheduled: 1, deprecated: 1, unsupported: 1, "end-of-life": 1, removed: 1 },
    };
    const results = [
      { status: "error", message: "boom" },
      { status: "ok", matches: [] },
      { status: "deprecated", matches: [match, { ruleId: "r2", event: "e", sources: [{ url: "" }] }] },
      { status: "scheduled", matches: [{ ruleId: "r3", event: "e" }] },
    ];
    const out = formatCheckAllMarkdown([{ purl: "pkg:npm/a", version: "1" }] as never, { summary, results } as never, {
      asOf: "2026-01-01",
      dataStatus,
    });
    assert.match(out, /as of 2026-01-01/);
    assert.match(out, /\*\*errors\*\*/);
    assert.match(out, /\*\*removed\*\*/);
    assert.match(out, /`item 2`/);
    assert.match(out, /boom/);
    assert.match(out, /Warning/);

    const empty = formatCheckAllMarkdown(
      [],
      {
        summary: {
          total: 0,
          errors: 0,
          byStatus: { ok: 0, scheduled: 0, deprecated: 0, unsupported: 0, "end-of-life": 0, removed: 0 },
        },
        results: [],
      } as never,
      { dataStatus: freshStatus },
    );
    assert.doesNotMatch(empty, /Findings/);
    assert.match(empty, /Lifecycle data/);
    assert.doesNotMatch(empty, /Warning/);
  });

  it("formats replacements in each shape", () => {
    assert.match(
      formatReplacementMarkdown("pkg:npm/a", "1", {
        replacement: "note",
        replacements: [],
        noSuccessor: { source: "https://v.example" },
      } as never),
      /names no successor[\s\S]*note/,
    );
    assert.doesNotMatch(
      formatReplacementMarkdown("pkg:npm/a", "1", {
        replacement: null,
        replacements: [],
        noSuccessor: { source: "https://v.example" },
      } as never),
      /note/,
    );
    const withList = formatReplacementMarkdown("pkg:npm/a", "1", {
      replacement: "pkg:npm/b",
      replacements: [
        { name: "b", purl: "pkg:npm/b", vers: "vers:npm/>=2", kind: "drop-in", note: "easy" },
        { name: "c", purl: "pkg:npm/c", kind: "alt" },
      ],
    } as never);
    assert.match(withList, /easy/);
    assert.match(withList, /\[alt\]/);
    assert.match(
      formatReplacementMarkdown("pkg:npm/a", "1", { replacement: "pkg:npm/b", replacements: [] } as never),
      /Suggested replacement/,
    );
    assert.match(
      formatReplacementMarkdown("pkg:npm/a", "1", { replacement: null, replacements: [] } as never),
      /No suggested replacement/,
    );
  });

  it("formats rules", () => {
    assert.match(formatRulesMarkdown("pkg:npm/a", []), /No lifecycle rules/);
    const out = formatRulesMarkdown("pkg:npm/a", [
      { id: "r1", event: "deprecated", vers: "vers:npm/<2", deadline: "2026-01-01", replacement: "pkg:npm/b" },
      { id: "r2", event: "end-of-life", vers: "vers:npm/*" },
    ] as never);
    assert.match(out, /r1/);
    assert.match(out, /\| - \| - \|/);
  });

  it("formats stale results", () => {
    const base = { asOf: "2026-01-01", soonWithin: "30d", counts: { stale: 1, staleSoon: 1, fresh: 2, total: 4 } };
    assert.match(formatStaleMarkdown({ ...base, stale: [], staleSoon: [] } as never), /No rules need review/);
    const out = formatStaleMarkdown({
      ...base,
      stale: [{ ruleId: "a", reviewedAt: "2025-01-01", ageDays: 400, maxReviewAgeDays: 365 }],
      staleSoon: [{ ruleId: "b", reviewedAt: "2025-12-01", daysUntilStale: 5, maxReviewAgeDays: 365 }],
    } as never);
    assert.match(out, /Already stale/);
    assert.match(out, /Turning stale soon/);
    assert.doesNotMatch(
      formatStaleMarkdown({
        ...base,
        stale: [{ ruleId: "a", reviewedAt: "x", ageDays: 1, maxReviewAgeDays: 1 }],
        staleSoon: [],
      } as never),
      /Turning stale soon/,
    );
    assert.doesNotMatch(
      formatStaleMarkdown({
        ...base,
        stale: [],
        staleSoon: [{ ruleId: "b", reviewedAt: "x", daysUntilStale: 1, maxReviewAgeDays: 1 }],
      } as never),
      /Already stale/,
    );
  });

  it("formats upcoming and recent results", () => {
    const head = { within: "90d", asOf: "2026-01-01", until: "2026-04-01", since: "2025-10-01", count: 2 };
    assert.match(formatUpcomingMarkdown({ ...head, items: [] } as never), /No upcoming deadlines/);
    assert.match(formatRecentMarkdown({ ...head, items: [] } as never), /No recent deadlines/);
    const items = [
      {
        deadline: "2026-02-01",
        daysLeft: 31,
        daysAgo: 3,
        severity: "high",
        purl: "pkg:npm/a",
        event: "eol",
        estimated: true,
        replacement: "pkg:npm/b",
      },
      { deadline: "2026-03-01", daysLeft: 60, daysAgo: 9, severity: "low", purl: "pkg:npm/c", event: "eol" },
    ];
    const up = formatUpcomingMarkdown({ ...head, items } as never);
    assert.match(up, /\(estimated\)/);
    assert.match(up, /31d/);
    const rec = formatRecentMarkdown({ ...head, items } as never);
    assert.match(rec, /\(estimated\)/);
    assert.match(rec, /3d/);
  });

  it("formats forecasts", () => {
    assert.match(
      formatForecastMarkdown({ today: "2026-01-01", until: "2026-12-31", total: 0, groups: [] } as never),
      /No dated lifecycle events/,
    );
    const out = formatForecastMarkdown({
      today: "2026-01-01",
      until: "2026-12-31",
      total: 2,
      groups: [
        { month: "2026-02", events: [{ date: "2026-02-01", title: "A", severity: "high", ruleId: "r" }] },
        { month: "2026-03", events: [{ date: "2026-03-01", title: "B", severity: "low", ruleId: "s" }] },
      ],
    } as never);
    assert.match(out, /\*\*2\*\* months/);
    assert.match(out, /#### 2026-03/);
    assert.match(
      formatForecastMarkdown({
        today: "a",
        until: "b",
        total: 1,
        groups: [{ month: "m", events: [] }],
      } as never),
      /\*\*1\*\* month\./,
    );
  });
});
