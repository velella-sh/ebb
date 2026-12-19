import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  assessRuntime,
  checkRuntimeCoverage,
  deadlineMatchesOfficial,
  EXIT_GAPS,
  formatCoverageText,
  ruleCoversLineRange,
  type ExpectedRuntime,
  coverageIssueMarker,
  coverageIssueTitle,
  formatCoverageIssueBody,
  formatCoverageTable,
  loadExpectedRuntimes,
  loadRegistryRulesForRoot,
  writeCoverageDoc,
  COVERAGE_ISSUE_MARKER,
  type RuntimeCoverage,
} from "../tools/coverage/runtimes.js";
import { type RegistryV2Rule } from "../src/registry.js";
import { spawnSync } from "node:child_process";
import { rule as fixtureRule } from "./coverage-report/fixture.js";

const baseRule = (over: Partial<RegistryV2Rule> & Pick<RegistryV2Rule, "id" | "vers" | "event">): RegistryV2Rule => ({
  ecosystem: "nodejs",
  purl: "pkg:generic/nodejs",
  title: over.id,
  summary: over.id,
  severity: over.event === "scheduled-end-of-life" ? "low" : "high",
  replacement: "A supported Node.js release",
  sources: [{ title: "t", url: "https://example.com/", accessedAt: "2026-11-15" }],
  provenance: {
    observedAt: "2026-11-15",
    reviewedAt: "2026-11-15",
    reviewer: "unreviewed",
    method: "manual",
  },
  ...over,
});

test("assessRuntime reports missing end rules and missing scheduled rules", () => {
  const expected: ExpectedRuntime = {
    runtime: "nodejs",
    purl: "pkg:generic/nodejs",
    registry: "nodejs.json",
    scheduleUrl: "https://example.com/schedule",
    reviewedAt: "2026-11-15",
    sources: [],
    lines: [
      { id: "18", sampleVersion: "18.20.0", lineVers: "vers:semver/>=18.0.0|<19.0.0", status: "ended" },
      {
        id: "22",
        sampleVersion: "22.11.0",
        lineVers: "vers:semver/>=22.0.0|<23.0.0",
        status: "supported",
        end: { date: "2027-04-30", precision: "day" },
        requiresScheduled: true,
      },
      { id: "24", sampleVersion: "24.1.0", lineVers: "vers:semver/>=24.0.0|<25.0.0", status: "policy" },
    ],
  };
  const rules = [
    baseRule({
      id: "nodejs.runtime.eol-18",
      vers: "vers:semver/>=18.0.0|<19.0.0",
      event: "end-of-life",
    }),
    baseRule({
      id: "nodejs.runtime.eol-22",
      vers: "vers:semver/>=22.0.0|<23.0.0",
      event: "end-of-life",
      deadline: "2027-04-30",
    }),
  ];
  const result = assessRuntime(expected, rules);
  assert.equal(result.complete, false);
  assert.deepEqual(result.missingLines, []);
  assert.deepEqual(result.missingScheduled, ["22"]);
});

test("assessRuntime treats a documented coverage limit as complete", () => {
  const result = assessRuntime(
    {
      runtime: "bun",
      purl: "pkg:generic/bun",
      registry: "deno.json",
      scheduleUrl: "https://bun.com/",
      reviewedAt: "2026-11-15",
      sources: [],
      coverageLimit: "No dated policy.",
      lines: [],
    },
    [],
  );
  assert.equal(result.complete, true);
  assert.equal(result.coverageLimit, "No dated policy.");
});

test("assessRuntime skips supported lines without a fixed EOL (Temurin at-least floors)", () => {
  const result = assessRuntime(
    {
      runtime: "java",
      purl: "pkg:generic/java",
      registry: "java.json",
      scheduleUrl: "https://adoptium.net/support/",
      reviewedAt: "2026-11-15",
      sources: [],
      lines: [
        { id: "11", sampleVersion: "11.0.33", lineVers: "vers:semver/>=11.0.0|<12.0.0", status: "supported" },
        { id: "17", sampleVersion: "17.0.21", lineVers: "vers:semver/>=17.0.0|<18.0.0", status: "supported" },
        { id: "21", sampleVersion: "21.0.13", lineVers: "vers:semver/>=21.0.0|<22.0.0", status: "supported" },
        { id: "25", sampleVersion: "25.0.5", lineVers: "vers:semver/>=25.0.0|<26.0.0", status: "supported" },
      ],
    },
    [],
  );
  assert.equal(result.complete, true);
  assert.deepEqual(result.gaps, []);
});

test("an exact 26.0.0 rule does not cover the Node.js 26 release line", () => {
  const lineVers = "vers:semver/>=26.0.0|<27.0.0";
  assert.equal(ruleCoversLineRange("vers:semver/26.0.0", lineVers), false);
  assert.equal(ruleCoversLineRange("vers:semver/>=26.0.0|<27.0.0", lineVers), true);

  const expected: ExpectedRuntime = {
    runtime: "nodejs",
    purl: "pkg:generic/nodejs",
    registry: "nodejs.json",
    scheduleUrl: "https://example.com/",
    reviewedAt: "2026-11-15",
    sources: [],
    lines: [
      {
        id: "26",
        sampleVersion: "26.0.0",
        lineVers,
        status: "supported",
        end: { date: "2029-04-30", precision: "day" },
        requiresScheduled: true,
      },
    ],
  };
  const rules = [
    baseRule({
      id: "nodejs.runtime.eol-26-exact",
      vers: "vers:semver/26.0.0",
      event: "scheduled-end-of-life",
      deadline: "2029-04-30",
    }),
  ];
  const result = assessRuntime(expected, rules);
  assert.equal(result.complete, false);
  assert.equal(result.gaps[0]?.kind, "incomplete-range");
});

test("line coverage rejects holes and handles unbounded and exclusive endpoints", () => {
  const line = "vers:semver/>=26.0.0|<27.0.0";
  assert.equal(ruleCoversLineRange("vers:semver/>=26.0.0|!=26.0.2|<27.0.0", line), false);
  assert.equal(ruleCoversLineRange("vers:semver/!=27.0.0|>=26.0.0", line), true);
  assert.equal(ruleCoversLineRange("vers:semver/>26.0.0|<27.0.0", line), false);
  assert.equal(ruleCoversLineRange("vers:semver/>=26.0.0|<26.0.2|>=26.0.3|<27.0.0", line), false);
  assert.equal(ruleCoversLineRange("vers:semver/>=1.10.0|<1.99.0", "vers:semver/<1.99.0"), false);
  assert.equal(ruleCoversLineRange("vers:semver/*", "vers:semver/<1.99.0"), true);
});

test("a wrongly dated scheduled rule is not rescued by a correctly dated non-scheduled rule", () => {
  const lineVers = "vers:semver/>=22.0.0|<23.0.0";
  const expected: ExpectedRuntime = {
    runtime: "nodejs",
    purl: "pkg:generic/nodejs",
    registry: "nodejs.json",
    scheduleUrl: "https://example.com/",
    reviewedAt: "2026-11-15",
    sources: [],
    lines: [
      {
        id: "22",
        sampleVersion: "22.11.0",
        lineVers,
        status: "supported",
        end: { date: "2027-04-30", precision: "day" },
        requiresScheduled: true,
      },
    ],
  };
  const rules = [
    baseRule({
      id: "nodejs.runtime.eol-22-scheduled-wrong",
      vers: lineVers,
      event: "scheduled-end-of-life",
      deadline: "2027-05-01",
    }),
    baseRule({
      id: "nodejs.runtime.eol-22-ended-correct",
      vers: lineVers,
      event: "end-of-life",
      deadline: "2027-04-30",
    }),
  ];
  assert.equal(deadlineMatchesOfficial("2027-05-01", { date: "2027-04-30", precision: "day" }), false);
  const result = assessRuntime(expected, rules);
  assert.equal(result.complete, false);
  assert.equal(result.gaps[0]?.kind, "deadline-mismatch");
});

test("checks standard and final deadlines when separate rules encode both support phases", () => {
  const lineVers = "vers:semver/>=2023.0.0|<2024.0.0";
  const expected: ExpectedRuntime = {
    runtime: "amazon-linux",
    purl: "pkg:generic/amzn",
    registry: "container.json",
    scheduleUrl: "https://example.com/schedule",
    reviewedAt: "2026-12-05",
    sources: [],
    lines: [
      {
        id: "2023",
        sampleVersion: "2023.0.0",
        lineVers,
        status: "supported",
        end: { date: "2027-06-30", precision: "day" },
        extendedEnd: { date: "2029-06-30", precision: "day" },
      },
    ],
  };
  const standard = baseRule({
    id: "standard",
    vers: lineVers,
    event: "end-of-active-support",
    deadline: "2027-06-30",
  });
  const final = baseRule({
    id: "final",
    vers: lineVers,
    event: "scheduled-end-of-life",
    deadline: "2029-06-30",
  });
  assert.equal(assessRuntime(expected, [standard, final]).complete, true);
  assert.match(
    assessRuntime(expected, [{ ...standard, deadline: "2027-06-29" }, final]).gaps[0]?.detail ?? "",
    /standard support/,
  );
  assert.match(
    assessRuntime(expected, [standard, { ...final, deadline: "2027-06-30" }]).gaps[0]?.detail ?? "",
    /2029-06-30/,
  );
  assert.deepEqual(assessRuntime(expected, [standard]).missingLines, ["2023"]);
});

test("checkRuntimeCoverage reads expected JSON against the real registry", async () => {
  const report = await checkRuntimeCoverage();
  assert.ok(report.runtimes.length >= 10);
  assert.ok(report.runtimes.some((r) => r.runtime === "nodejs"));
  assert.ok(report.runtimes.some((r) => r.runtime === "bun" && r.complete));
  const java = report.runtimes.find((r) => r.runtime === "java");
  assert.ok(java, "java expected runtime must be present");
  const text = formatCoverageText(report);
  assert.match(text, /Runtime release-line coverage/);
  assert.ok(java.complete, "java including Temurin LTS without fixed EOL must be complete");
  assert.ok(report.runtimes.some((runtime) => runtime.runtime === "postgresql"));
  assert.ok(report.runtimes.some((runtime) => runtime.runtime === "amazon-linux" && runtime.complete));
  assert.ok(!report.runtimes.find((runtime) => runtime.runtime === "debian")?.gaps.some((gap) => gap.line === "12"));
  assert.ok(report.runtimes.some((runtime) => runtime.runtime === "postgresql (official image)"));
});

test("checkRuntimeCoverage fails closed when an expected line has no rule", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-coverage-"));
  try {
    await mkdir(join(root, "tools/coverage/expected"), { recursive: true });
    await mkdir(join(root, "registry"), { recursive: true });
    await writeFile(
      join(root, "tools/coverage/expected/nodejs.json"),
      JSON.stringify({
        runtime: "nodejs",
        purl: "pkg:generic/nodejs",
        registry: "nodejs.json",
        scheduleUrl: "https://example.com/",
        reviewedAt: "2026-11-15",
        sources: [],
        lines: [{ id: "99", sampleVersion: "99.0.0", lineVers: "vers:semver/>=99.0.0|<100.0.0", status: "ended" }],
      }),
    );
    await writeFile(
      join(root, "registry/nodejs.json"),
      JSON.stringify({
        schemaVersion: "ebb.registry.v2",
        ecosystem: "nodejs",
        rules: [
          {
            id: "nodejs.runtime.eol-18",
            ecosystem: "nodejs",
            purl: "pkg:generic/nodejs",
            vers: "vers:semver/>=18.0.0|<19.0.0",
            event: "end-of-life",
            title: "Node.js 18 is end-of-life",
            summary: "ended",
            severity: "high",
            replacement: "A supported Node.js release",
            sources: [{ title: "t", url: "https://example.com/", accessedAt: "2026-11-15" }],
            provenance: {
              observedAt: "2026-11-15",
              reviewedAt: "2026-11-15",
              reviewer: "unreviewed",
              method: "manual",
            },
          },
        ],
      }),
    );
    const report = await checkRuntimeCoverage(root);
    assert.equal(report.complete, false);
    assert.deepEqual(report.runtimes[0]?.missingLines, ["99"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("exact 26.0.0 and wrong-scheduled fixtures leave coverage incomplete (CLI exit 1)", async () => {
  assert.equal(EXIT_GAPS, 1);
  for (const fixture of [
    {
      name: "exact-26",
      lines: [
        {
          id: "26",
          sampleVersion: "26.0.0",
          lineVers: "vers:semver/>=26.0.0|<27.0.0",
          status: "supported" as const,
          end: { date: "2029-04-30", precision: "day" as const },
          requiresScheduled: true,
        },
      ],
      rules: [
        {
          id: "nodejs.runtime.eol-26-exact",
          vers: "vers:semver/26.0.0",
          event: "scheduled-end-of-life",
          title: "exact only",
          summary: "exact",
          severity: "low",
          deadline: "2029-04-30",
        },
      ],
      kind: "incomplete-range",
    },
    {
      name: "wrong-scheduled",
      lines: [
        {
          id: "22",
          sampleVersion: "22.11.0",
          lineVers: "vers:semver/>=22.0.0|<23.0.0",
          status: "supported" as const,
          end: { date: "2027-04-30", precision: "day" as const },
          requiresScheduled: true,
        },
      ],
      rules: [
        {
          id: "nodejs.runtime.eol-22-scheduled-wrong",
          vers: "vers:semver/>=22.0.0|<23.0.0",
          event: "scheduled-end-of-life",
          title: "wrong day",
          summary: "wrong",
          severity: "low",
          deadline: "2027-05-01",
        },
        {
          id: "nodejs.runtime.eol-22-ended-correct",
          vers: "vers:semver/>=22.0.0|<23.0.0",
          event: "end-of-life",
          title: "correct day non-scheduled",
          summary: "correct",
          severity: "high",
          deadline: "2027-04-30",
        },
      ],
      kind: "deadline-mismatch",
    },
  ]) {
    const root = await mkdtemp(join(tmpdir(), `ebb-coverage-${fixture.name}-`));
    try {
      await mkdir(join(root, "tools/coverage/expected"), { recursive: true });
      await mkdir(join(root, "registry"), { recursive: true });
      await writeFile(
        join(root, "tools/coverage/expected/nodejs.json"),
        JSON.stringify({
          runtime: "nodejs",
          purl: "pkg:generic/nodejs",
          registry: "nodejs.json",
          scheduleUrl: "https://example.com/",
          reviewedAt: "2026-11-15",
          sources: [],
          lines: fixture.lines,
        }),
      );
      await writeFile(
        join(root, "registry/nodejs.json"),
        JSON.stringify({
          schemaVersion: "ebb.registry.v2",
          ecosystem: "nodejs",
          rules: fixture.rules.map((rule) => ({
            ecosystem: "nodejs",
            purl: "pkg:generic/nodejs",
            replacement: "A supported Node.js release",
            sources: [{ title: "t", url: "https://example.com/", accessedAt: "2026-11-15" }],
            provenance: {
              observedAt: "2026-11-15",
              reviewedAt: "2026-11-15",
              reviewer: "unreviewed",
              method: "manual",
            },
            ...rule,
          })),
        }),
      );
      const report = await checkRuntimeCoverage(root);
      assert.equal(report.complete, false, fixture.name);
      assert.equal(report.runtimes[0]?.gaps[0]?.kind, fixture.kind, fixture.name);
      assert.match(formatCoverageText(report), new RegExp(fixture.kind));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test("check() and upcoming() preserve month precision for Python 3.11–3.16", async () => {
  const { check, upcoming } = await import("../src/index.js");
  for (const [version, month] of [
    ["3.11.10", "2027-10"],
    ["3.12.7", "2028-10"],
    ["3.13.0", "2029-10"],
    ["3.14.0", "2030-10"],
    ["3.15.0", "2031-10"],
    ["3.16.0", "2032-10"],
  ] as const) {
    const result = check("pkg:generic/python", version);
    const match = result.matches.find(
      (m) => m.ruleId === `python.runtime.eol-${version.split(".").slice(0, 2).join(".")}`,
    );
    assert.ok(match, `expected scheduled match for ${version}`);
    assert.equal(match.datePrecision, "month");
    assert.ok(match.date?.startsWith(month), `date ${match.date} should start with ${month}`);
  }

  const upcomingResult = upcoming({ within: "2500d", ecosystem: "python", asOf: "2026-11-15" });
  for (const month of ["2027-10", "2028-10", "2029-10", "2030-10", "2031-10", "2032-10"] as const) {
    const item = upcomingResult.items.find(
      (i) => i.deadline.startsWith(month) && i.ruleId.startsWith("python.runtime.eol-3."),
    );
    assert.ok(item, `upcoming missing Python month ${month}`);
    assert.equal(item.datePrecision, "month");
  }
});

test("check() and upcoming() preserve month precision for Ubuntu standard support", async () => {
  const { check, upcoming } = await import("../src/index.js");
  const asOf = "2026-12-06";
  const calendar = upcoming({ within: "5y", ecosystem: "container", asOf });
  for (const [line, version, month] of [
    ["22.04", "22.4.0", "2027-05"],
    ["24.04", "24.4.0", "2029-05"],
    ["26.04", "26.4.0", "2031-05"],
    ["26.10", "26.10.0", "2027-07"],
  ] as const) {
    const ruleId = `container.host-ubuntu.eol-${line}`;
    const match = check("pkg:generic/ubuntu", version, asOf).matches.find((item) => item.ruleId === ruleId);
    assert.ok(match, `missing lifecycle match for Ubuntu ${line}`);
    assert.equal(match.date?.slice(0, 7), month, ruleId);
    assert.equal(match.datePrecision, "month", ruleId);

    const milestone = calendar.items.find((item) => item.ruleId === ruleId);
    assert.ok(milestone, `missing upcoming milestone for Ubuntu ${line}`);
    assert.equal(milestone.deadline.slice(0, 7), month, ruleId);
    assert.equal(milestone.datePrecision, "month", ruleId);
  }
});

test("check() and upcoming() cover scheduled Node.js 27", async () => {
  const { check, upcoming } = await import("../src/index.js");
  const result = check("pkg:generic/nodejs", "27.0.0");
  const match = result.matches.find((m) => m.ruleId === "nodejs.runtime.eol-27");
  assert.ok(match, "expected scheduled match for Node.js 27");
  assert.equal(match.event, "scheduled");
  assert.equal(match.date, "2030-04-30");

  const upcomingResult = upcoming({ within: "1500d", ecosystem: "nodejs", asOf: "2026-11-27" });
  const item = upcomingResult.items.find((i) => i.ruleId === "nodejs.runtime.eol-27");
  assert.ok(item, "upcoming missing Node.js 27 deadline");
  assert.equal(item.deadline, "2030-04-30");
});

const rule = (id: string, fields: Partial<Record<keyof RegistryV2Rule, unknown>> = {}): RegistryV2Rule => {
  const made = fixtureRule(id, {
    event: "end-of-life",
    deadline: "2025-04-30",
    sources: [{ title: "Vendor", url: "https://vendor.example.com/a", accessedAt: "2026-11-01" }],
  }) as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) delete made[key];
    else made[key] = value;
  }
  return made as unknown as RegistryV2Rule;
};

const runtime = (lines: ExpectedRuntime["lines"], extra: Partial<ExpectedRuntime> = {}): ExpectedRuntime => ({
  runtime: "nodejs",
  purl: "pkg:generic/nodejs",
  registry: "nodejs.json",
  scheduleUrl: "https://example.com/schedule",
  reviewedAt: "2026-11-15",
  sources: [],
  lines,
  ...extra,
});

const line22: ExpectedRuntime["lines"][number] = {
  id: "22",
  sampleVersion: "22.1.0",
  lineVers: "vers:semver/>=22.0.0|<23.0.0",
  status: "supported",
  end: { date: "2025-04-30", precision: "day" },
};

test("deadlineMatchesOfficial honours day and month precision", () => {
  assert.equal(deadlineMatchesOfficial(undefined, { date: "2025-04-30", precision: "day" }), false);
  assert.equal(deadlineMatchesOfficial("2025-04-30", { date: "2025-04-30", precision: "day" }), true);
  assert.equal(deadlineMatchesOfficial("2025-04-29", { date: "2025-04-30", precision: "day" }), false);
  assert.equal(deadlineMatchesOfficial("2025-04-29", { date: "2025-04", precision: "month" }), true);
  assert.equal(deadlineMatchesOfficial("2025", { date: "2025", precision: "month" }), false);
});

test("assessRuntime flags a line missing lineVers and skips policy lines", () => {
  const result = assessRuntime(
    runtime([
      { id: "x", sampleVersion: "1.0.0", status: "ended" } as ExpectedRuntime["lines"][number],
      { ...line22, id: "policy", status: "policy" },
    ]),
    [],
  );
  assert.equal(result.complete, false);
  assert.deepEqual(result.missingLines, ["x"]);
  assert.equal(result.gaps[0]?.kind, "incomplete-range");
  assert.match(formatCoverageText({ runtimes: [result], complete: false }), /missing lineVers/u);
});

test("assessRuntime distinguishes sample-only matches from absent rules", () => {
  const sampleOnly = rule("partial", { vers: "vers:semver/>=22.0.0|<22.5.0" });
  const result = assessRuntime(
    runtime([
      { ...line22, status: "ended" },
      { ...line22, id: "40", sampleVersion: "40.0.0", lineVers: "vers:semver/>=40.0.0|<41.0.0", status: "ended" },
    ]),
    [sampleOnly],
  );
  assert.deepEqual(
    result.gaps.map((gap) => gap.kind),
    ["incomplete-range", "missing-rule"],
  );
  assert.match(result.gaps[0]!.detail, /match sample/u);
  assert.match(result.gaps[1]!.detail, /no end rule covers/u);
});

test("assessRuntime reports a missing scheduled rule and a mismatched scheduled date", () => {
  const missing = assessRuntime(runtime([line22]), [rule("ended")]);
  assert.deepEqual(missing.missingScheduled, ["22"]);
  assert.equal(missing.gaps[0]?.kind, "missing-scheduled");

  const wrong = assessRuntime(runtime([line22]), [
    rule("sched", { event: "scheduled-end-of-life", deadline: "2026-01-01" }),
  ]);
  assert.equal(wrong.gaps[0]?.kind, "deadline-mismatch");
  assert.match(wrong.gaps[0]!.detail, /scheduled-end-of-life:2026-01-01/u);

  const none = assessRuntime(runtime([line22]), [
    rule("sched", { event: "scheduled-end-of-life", deadline: undefined }),
  ]);
  assert.match(none.gaps[0]!.detail, /\(none\)/u);

  const ok = assessRuntime(runtime([line22]), [rule("sched", { event: "scheduled-end-of-life" })]);
  assert.equal(ok.complete, true);
});

test("assessRuntime requires an endOfLifeMonth hint for month-precision scheduled ends", () => {
  const monthLine = { ...line22, end: { date: "2025-04", precision: "month" as const } };
  const scheduled = rule("sched", { event: "scheduled-end-of-life", deadline: "2025-04-30" });
  const bare = assessRuntime(runtime([monthLine]), [scheduled]);
  assert.equal(bare.gaps[0]?.kind, "deadline-mismatch");
  assert.match(bare.gaps[0]!.detail, /endOfLifeMonth=2025-04/u);

  const hinted = assessRuntime(runtime([monthLine]), [
    { ...scheduled, "x-ebb": "ignored", "x-meta": { endOfLifeMonth: "2025-04" } } as unknown as RegistryV2Rule,
  ]);
  assert.equal(hinted.complete, true);

  const wrongHint = assessRuntime(runtime([monthLine]), [
    { ...scheduled, "x-meta": { endOfLifeMonth: 4 }, "x-other": "text" } as unknown as RegistryV2Rule,
  ]);
  assert.equal(wrongHint.complete, false);
});

test("assessRuntime checks extended-end rules and ended lines with scheduled rules", () => {
  const extended = {
    ...line22,
    extendedEnd: { date: "2026-04-30", precision: "day" as const },
  };
  const active = rule("active", { event: "end-of-active-support", deadline: "2024-10-30" });
  const sched = rule("sched", { event: "scheduled-end-of-life", deadline: "2026-04-30" });
  const mismatch = assessRuntime(runtime([extended]), [active, sched]);
  assert.equal(mismatch.gaps[0]?.kind, "deadline-mismatch");
  assert.match(mismatch.gaps[0]!.detail, /standard support end/u);

  const ended = { ...line22, status: "ended" as const };
  const badScheduled = assessRuntime(runtime([ended]), [
    rule("sched", { event: "scheduled-end-of-life", deadline: "2030-01-01" }),
  ]);
  assert.match(badScheduled.gaps[0]!.detail, /does not match scheduled deadline\(s\) 2030-01-01/u);
  const noDeadline = assessRuntime(runtime([ended]), [
    rule("sched", { event: "scheduled-end-of-life", deadline: undefined }),
  ]);
  assert.match(noDeadline.gaps[0]!.detail, /\(none\)/u);
  const fine = assessRuntime(runtime([ended]), [rule("sched", { event: "scheduled-end-of-life" })]);
  assert.equal(fine.complete, true);
});

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "ebb-runtimes-cov-"));
  await mkdir(join(root, "tools/coverage/expected"), { recursive: true });
  await mkdir(join(root, "registry"), { recursive: true });
  return root;
}

const registryJson = (rules: RegistryV2Rule[]) =>
  JSON.stringify({ schemaVersion: "ebb.registry.v2", ecosystem: "nodejs", rules });

test("loadExpectedRuntimes filters products, Actions files and rejects malformed entries", async () => {
  const root = await tempRoot();
  try {
    const dir = join(root, "tools/coverage/expected");
    await writeFile(join(dir, "plain.json"), JSON.stringify(runtime([])));
    await writeFile(join(dir, "product.json"), JSON.stringify(runtime([], { runtime: "db", scope: "database" })));
    await writeFile(join(dir, "github-actions.json"), "not json at all");
    await writeFile(join(dir, "notes.txt"), "ignored");
    assert.deepEqual(
      (await loadExpectedRuntimes(dir)).map((entry) => entry.runtime),
      ["nodejs"],
    );
    assert.deepEqual(
      (await loadExpectedRuntimes(dir, true)).map((entry) => entry.runtime),
      ["nodejs", "db"],
    );
    await writeFile(join(dir, "bad.json"), JSON.stringify({ runtime: "bad" }));
    await assert.rejects(loadExpectedRuntimes(dir), /bad\.json must be an ExpectedRuntime object/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("loadRegistryRulesForRoot filters by identity, event and symbol usage", async () => {
  const root = await tempRoot();
  try {
    const symbol = rule("symbol", {
      usage: [{ kind: "symbol", language: "javascript", module: "fs", symbol: "exists", shape: "call" } as never],
    });
    const other = rule("other", { purl: "pkg:generic/other" });
    const active = rule("active", { event: "end-of-active-support" });
    const eol = rule("eol");
    await writeFile(join(root, "registry/nodejs.json"), registryJson([symbol, other, active, eol]));
    const plain = await loadRegistryRulesForRoot(root, "nodejs.json", "pkg:generic/nodejs");
    assert.deepEqual(
      plain.map((entry) => entry.id),
      ["eol"],
    );
    const withActive = await loadRegistryRulesForRoot(root, "nodejs.json", "pkg:generic/nodejs", true);
    assert.deepEqual(
      withActive.map((entry) => entry.id),
      ["active", "eol"],
    );
    await writeFile(join(root, "registry/broken.json"), JSON.stringify({ schemaVersion: "nope" }));
    await assert.rejects(
      loadRegistryRulesForRoot(root, "broken.json", "pkg:generic/nodejs"),
      /registry\/broken\.json is invalid/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("checkRuntimeCoverage assesses the official image counterpart too", async () => {
  const root = await tempRoot();
  try {
    const expected = runtime([{ ...line22, status: "ended" }], {
      officialImage: { purl: "pkg:generic/nodejs-image", registry: "nodejs.json" },
    });
    await writeFile(join(root, "tools/coverage/expected/nodejs.json"), JSON.stringify(expected));
    await writeFile(join(root, "registry/nodejs.json"), registryJson([rule("eol")]));
    const report = await checkRuntimeCoverage(root);
    assert.deepEqual(
      report.runtimes.map((entry) => entry.runtime),
      ["nodejs", "nodejs (official image)"],
    );
    assert.equal(report.runtimes[0]?.complete, true);
    assert.equal(report.runtimes[1]?.complete, false);
    assert.equal(report.complete, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const gapped: RuntimeCoverage = {
  runtime: "nodejs",
  complete: false,
  missingLines: ["18"],
  missingScheduled: ["22"],
  gaps: [
    { runtime: "nodejs", line: "18", kind: "missing-rule", detail: "d1" },
    { runtime: "nodejs", line: "20", kind: "incomplete-range", detail: "d2" },
    { runtime: "nodejs", line: "22", kind: "deadline-mismatch", detail: "d3" },
  ],
};
const limited: RuntimeCoverage = {
  runtime: "legacy",
  complete: true,
  coverageLimit: "no calendar",
  missingLines: [],
  missingScheduled: [],
  gaps: [],
};
const complete: RuntimeCoverage = { runtime: "bun", complete: true, missingLines: [], missingScheduled: [], gaps: [] };

test("text and table formatters cover gap, limit and complete rows", () => {
  const text = formatCoverageText({ runtimes: [gapped, limited, complete], complete: false });
  assert.match(text, /nodejs: gaps\n {2}missing lines: 18\n {2}missing scheduled: 22\n/u);
  assert.match(text, /incomplete-range: 20 — d2/u);
  assert.doesNotMatch(text, /missing-rule: 18/u);
  assert.match(text, /legacy: complete \(documented limit\)\n {2}no calendar/u);
  assert.match(text, /bun: complete\n/u);
  assert.match(text, /Coverage incomplete\./u);
  assert.match(formatCoverageText({ runtimes: [complete], complete: true }), /All in-scope runtimes are complete\./u);

  const table = formatCoverageTable({ runtimes: [gapped, limited, complete], complete: false });
  assert.match(table, /\| nodejs \| gaps \| 18 \| 22 \|/u);
  assert.match(table, /\| legacy \| limit \| — \| — \|/u);
  assert.match(table, /\| bun \| complete \| — \| — \|/u);
});

test("issue helpers embed the dedupe marker and list every gap section", () => {
  assert.equal(coverageIssueTitle("nodejs"), "runtime coverage gap: nodejs");
  assert.equal(coverageIssueMarker("nodejs"), `${COVERAGE_ISSUE_MARKER} runtime=nodejs`);
  const body = formatCoverageIssueBody(gapped);
  assert.ok(body.startsWith(coverageIssueMarker("nodejs")));
  assert.match(body, /### Missing end rules\n\n- \[ \] `18`/u);
  assert.match(body, /### Missing scheduled rules\n\n- \[ \] `22`/u);
  assert.match(body, /- \[ \] `20` \(incomplete-range\): d2/u);
  assert.match(body, /- \[ \] `22` \(deadline-mismatch\): d3/u);
  assert.doesNotMatch(body, /\(missing-rule\)/u);
  const bare = formatCoverageIssueBody(complete);
  assert.doesNotMatch(bare, /### Missing|### Other/u);
  assert.match(bare, /### How to fix/u);
});

test("writeCoverageDoc replaces only the generated table and rejects missing markers", async () => {
  const root = await tempRoot();
  try {
    const path = join(root, "coverage.md");
    await writeFile(path, "head\n<!-- runtime-coverage:begin -->\nold\n<!-- runtime-coverage:end -->\ntail\n");
    await writeCoverageDoc({ runtimes: [complete], complete: true }, path);
    const next = await readFile(path, "utf8");
    assert.match(next, /^head\n<!-- runtime-coverage:begin -->\n\n\| Runtime \|/u);
    assert.match(next, /\| bun \| complete \| — \| — \|\n\n<!-- runtime-coverage:end -->\ntail\n$/u);
    assert.doesNotMatch(next, /old/u);
    await writeFile(path, "<!-- runtime-coverage:end -->\n<!-- runtime-coverage:begin -->\n");
    await assert.rejects(writeCoverageDoc({ runtimes: [], complete: true }, path), /missing runtime-coverage markers/u);
    await writeFile(path, "nothing");
    await assert.rejects(writeCoverageDoc({ runtimes: [], complete: true }, path), /missing runtime-coverage markers/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the CLI prints the report and exits 0 or 1 depending on gaps", () => {
  const result = spawnSync(process.execPath, ["dist/tools/coverage/runtimes.js"], { encoding: "utf8" });
  assert.match(result.stdout, /^Runtime release-line coverage/u);
  assert.ok(result.status === 0 || result.status === 1, `unexpected exit ${result.status}: ${result.stderr}`);
  assert.equal(result.status === 0, /All in-scope runtimes are complete\./u.test(result.stdout));
});
