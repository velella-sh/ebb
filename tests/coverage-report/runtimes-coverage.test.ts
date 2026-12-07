import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { RegistryV2Rule } from "../../src/registry.js";
import {
  assessRuntime,
  checkRuntimeCoverage,
  coverageIssueMarker,
  coverageIssueTitle,
  deadlineMatchesOfficial,
  formatCoverageIssueBody,
  formatCoverageTable,
  formatCoverageText,
  loadExpectedRuntimes,
  loadRegistryRulesForRoot,
  writeCoverageDoc,
  COVERAGE_ISSUE_MARKER,
  type ExpectedRuntime,
  type RuntimeCoverage,
} from "../../tools/coverage/runtimes.js";
import { rule as baseRule } from "./fixture.js";

const rule = (id: string, fields: Partial<Record<keyof RegistryV2Rule, unknown>> = {}): RegistryV2Rule => {
  const made = baseRule(id, {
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
