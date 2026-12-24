import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runCli } from "../src/cli.js";
import { getDataLoader, setDataLoader } from "../src/data/load.js";
import { type RegistryV2 } from "../src/registry.js";
import { isColorSupported, createColors } from "../src/cli/format/color.js";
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

function createMockIo(stdinData?: string) {
  let stdoutData = "";
  let stderrData = "";

  const stdout = {
    write(str: string) {
      stdoutData += str;
      return true;
    },
  };

  const stderr = {
    write(str: string) {
      stderrData += str;
      return true;
    },
  };

  async function* stdinGen() {
    if (stdinData !== undefined) {
      yield Buffer.from(stdinData, "utf8");
    }
  }

  return {
    io: {
      stdout,
      stderr,
      stdin: stdinGen(),
    },
    get stdout() {
      return stdoutData;
    },
    get stderr() {
      return stderrData;
    },
  };
}

describe("CLI output formatting and snapshots", () => {
  it("respects NO_COLOR and terminal color settings", () => {
    assert.equal(isColorSupported({ noColor: true }), false);
    assert.equal(isColorSupported({ color: true }), true);

    const prevNoColor = process.env.NO_COLOR;
    try {
      process.env.NO_COLOR = "1";
      assert.equal(isColorSupported(), false);
      delete process.env.NO_COLOR;
    } finally {
      if (prevNoColor !== undefined) process.env.NO_COLOR = prevNoColor;
      else delete process.env.NO_COLOR;
    }

    const cEnabled = createColors(true);
    assert.ok(cEnabled.red("test").includes("\x1b[31m"));
    assert.ok(cEnabled.green("test").includes("\x1b[32m"));

    const cDisabled = createColors(false);
    assert.equal(cDisabled.red("test"), "test");
    assert.equal(cDisabled.green("test"), "test");
  });

  it("formats check in text format with sources, replacement and offing hint", async () => {
    const mock = createMockIo();
    const code = await runCli(["check", "pkg:npm/request@2.88.2", "--no-color"], mock.io);
    assert.equal(code, 1);

    const out = mock.stdout;
    // Status line
    assert.ok(out.includes("✖ pkg:npm/request@2.88.2: deprecated"));
    // Rule line
    assert.ok(out.includes("Rule: npm.package.request.deprecated"));
    // Event line
    assert.ok(out.includes("Event: deprecated"));
    // Replacement on its own line
    assert.ok(out.includes("Replacement: Native fetch"));
    // Sources link
    assert.ok(out.includes("Sources:"));
    assert.ok(out.includes("npmjs.com/package/request"));
    // Offing hint is removed
    assert.equal(out.includes("Offing can fix this"), false);
  });

  it("shows the marker only for explicit missing date evidence in check text", async (t) => {
    const original = getDataLoader();
    t.after(() => setDataLoader(original));
    const fixture = {
      schemaVersion: "ebb.registry.v2",
      ecosystem: "npm",
      rules: [
        {
          id: "fixture.deadline.deprecated",
          ecosystem: "npm",
          purl: "pkg:npm/deadline-fixture",
          vers: "vers:npm/*",
          event: "deprecated",
          severity: "low",
          title: "Deadline fixture",
          summary: "An offline formatting fixture.",
          sources: [{ title: "Fixture notice", url: "https://example.com/fixture", accessedAt: "2025-01-01" }],
          provenance: { observedAt: "2025-01-01", reviewedAt: "2025-01-01", reviewer: "fixture", method: "manual" },
        },
      ],
    } satisfies RegistryV2;
    const run = async (extra: Pick<RegistryV2["rules"][number], "deadline" | "noDeadline">, flags: string[] = []) => {
      const readSync = (path: string) =>
        path === "registry/npm.json"
          ? { ...fixture, rules: fixture.rules.map((rule) => ({ ...rule, ...extra })) }
          : original.readSync?.(path);
      setDataLoader({ readSync, read: async (path) => readSync(path) });
      const mock = createMockIo();
      assert.equal(await runCli(["check", "pkg:npm/deadline-fixture@1.0.0", "--no-color", ...flags], mock.io), 1);
      return mock.stdout;
    };
    const previous = await run({});
    assert.match(previous, /  Event: deprecated/);
    const noDeadline = {
      reason: "vendor-gives-no-date",
      source: "https://example.com/fixture",
      checkedAt: "2025-01-02",
    } as const;
    assert.equal(
      await run({ noDeadline }),
      previous.replace("  Event: deprecated\n", "  Event: deprecated\n  Deadline: no date announced by the vendor\n"),
    );
    assert.doesNotMatch(await run({ deadline: "2025-01-02" }), /no date announced by the vendor/);
    assert.deepEqual(
      JSON.parse(await run({ noDeadline }, ["--format", "json"])),
      JSON.parse(await run({}, ["--format", "json"])),
    );
  });

  it("shows days left for scheduled events in text output", async () => {
    const mock = createMockIo();
    const code = await runCli(
      ["check", "pkg:docker/library/node@22.0.0", "--as-of", "2026-01-01", "--no-color"],
      mock.io,
    );
    // Scheduled does not fail by default (fail-on defaults to deprecated)
    assert.equal(code, 0);

    const out = mock.stdout;
    assert.ok(out.includes("pkg:docker/library/node@22.0.0: scheduled"));
    assert.ok(out.includes("days left]"));
  });

  it("formats check in markdown format for PR comments", async () => {
    const mock = createMockIo();
    const code = await runCli(["check", "pkg:npm/request@2.88.2", "--format", "markdown"], mock.io);
    assert.equal(code, 1);

    const out = mock.stdout;
    assert.ok(out.includes("### Ebb Lifecycle Check: `pkg:npm/request@2.88.2`"));
    assert.ok(out.includes("| Status | Event | Confidence | Days Left | Replacement | Rule |"));
    assert.ok(out.includes("❌ deprecated"));
    assert.ok(out.includes("`Native fetch or a maintained HTTP client`"));
    assert.ok(out.includes("`npm.package.request.deprecated`"));
    assert.ok(out.includes("npmjs.com/package/request"));
    assert.equal(out.includes("Offing can fix this"), false);
  });

  it("formats check-all in markdown format with summary table", async () => {
    const jsonInput = JSON.stringify(["pkg:npm/axios@1.6.0", "pkg:npm/request@2.88.2"]);
    const mock = createMockIo(jsonInput);
    const code = await runCli(["check-all", "--format", "markdown"], mock.io);
    assert.equal(code, 1);

    const out = mock.stdout;
    assert.ok(out.includes("### Ebb Lifecycle Check Summary"));
    assert.ok(out.includes("| **Total Checked** | 2 |"));
    assert.ok(out.includes("| ❔ **no-data** | 1 |"));
    assert.ok(out.includes("| ❌ **deprecated** | 1 |"));
    assert.ok(out.includes("#### Findings"));
    assert.ok(out.includes("`pkg:npm/request@2.88.2`"));
    assert.ok(out.includes("`Native fetch or a maintained HTTP client`"));
    assert.equal(out.includes("Offing can fix this"), false);
  });

  it("accepts --no-hint as deprecated no-op", async () => {
    const mock1 = createMockIo();
    await runCli(["check", "pkg:npm/request@2.88.2", "--no-hint", "--no-color"], mock1.io);
    assert.equal(mock1.stdout.includes("Offing can fix this"), false);
  });

  it("enforces fail-on threshold correctly", async () => {
    // 1. Scheduled item with default fail-on (deprecated) -> exit 0
    const mock1 = createMockIo();
    const code1 = await runCli(["check", "pkg:docker/library/node@22.0.0", "--as-of", "2026-01-01"], mock1.io);
    assert.equal(code1, 0);

    // 2. Scheduled item with --fail-on scheduled -> exit 1
    const mock2 = createMockIo();
    const code2 = await runCli(
      ["check", "pkg:docker/library/node@22.0.0", "--as-of", "2026-01-01", "--fail-on", "scheduled"],
      mock2.io,
    );
    assert.equal(code2, 1);

    // 3. Deprecated item with --fail-on unsupported -> exit 0
    const mock3 = createMockIo();
    const code3 = await runCli(["check", "pkg:npm/request@2.88.2", "--fail-on", "unsupported"], mock3.io);
    assert.equal(code3, 0);

    // 4. Deprecated item with --fail-on none -> exit 0
    const mock4 = createMockIo();
    const code4 = await runCli(["check", "pkg:npm/request@2.88.2", "--fail-on", "none"], mock4.io);
    assert.equal(code4, 0);
  });
});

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
