import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { renderReport, summarize, type Review } from "../../tools/repo-scan/report.js";

type ReportRow = Parameters<typeof summarize>[0][number];
const sha = "1".repeat(40);
const context = {
  asOf: "2026-12-05",
  syftVersion: "1.57.2",
  ebbVersion: "0.2.1",
  dataVersion: "2026.12.04",
  rawLink: "https://github.com/velella-sh/ebb/releases/tag/repo-scan-2026-12-05",
};

function row(repository: string, count: number, event: "deprecated" | "scheduled"): ReportRow {
  const match = {
    ruleId: "npm.package.request.deprecated",
    event,
    date: null,
    daysLeft: null,
    replacement: null,
    reviewedAt: "2026-12-05",
    sources: [{ title: "Test fixture", url: "https://example.test/vendor", accessedAt: "2026-12-05" }],
  };
  return {
    pin: { repository, sha, manifestType: "npm", manifest: "package-lock.json", stars: 0, selectedOn: context.asOf },
    sbomSha256: "2".repeat(64),
    exitCode: 0,
    components: Array.from({ length: count }, () => ({
      purl: "pkg:npm/request@2.88.2",
      version: "2.88.2",
      locations: ["/package-lock.json"],
    })),
    ebb: {
      results: Array.from({ length: count }, () => ({
        schemaVersion: 1 as const,
        status: event === "deprecated" ? ("deprecated" as const) : ("scheduled" as const),
        version: "2.88.2",
        matches: [match],
      })),
      summary: {
        total: count,
        byStatus: { ok: 0, deprecated: 0, unsupported: 0, "end-of-life": 0, removed: 0, scheduled: 0, "no-data": 0 },
        byEvent: { deprecated: 0, unsupported: 0, "end-of-life": 0, removed: 0, scheduled: 0 },
        errors: 0,
      },
    },
  };
}

test("aggregates deprecated and actual end-of-life findings and replays a 30-finding sample", () => {
  const rows = [
    row("owner/one", 20, "deprecated"),
    row("owner/two", 14, "deprecated"),
    row("owner/three", 2, "scheduled"),
  ];
  const result = summarize(rows, "fixture-seed");
  assert.deepEqual(result.groups, [{ manifest: "npm", repositories: 3, components: 36, affected: 2 }]);
  assert.equal(result.findings, 34);
  assert.equal(result.frequency[0]?.count, 34);
  assert.equal(result.sample.length, 30);
  assert.deepEqual(result.sample, summarize([...rows].reverse(), "fixture-seed").sample);
  assert.notDeepEqual(result.sample, summarize(rows, "different-seed").sample);
  const reviews: Review[] = result.sample.map((finding, i) => ({
    id: finding.id,
    classification: i === 0 ? "dev-only" : "correct",
    evidence: `https://github.com/${finding.repository}/blob/${sha}/package-lock.json#L1`,
  }));
  const page = renderReport(result, reviews, context);
  assert.match(page, /\| npm \| 3 \| 36 \| 2 \|/u);
  assert.match(page, /29 correct, 0 wrong-version, 1 development-only, and 0 unused findings/u);
  assert.match(page, /3\.3%/u);
  assert.doesNotMatch(page, /owner\/(one|two|three)/u);
  const invalid = [
    { ...reviews[0]!, evidence: "https://github.com/owner/one/blob/main/package-lock.json" },
    ...reviews.slice(1),
  ];
  assert.throws(() => renderReport(result, invalid, context), /pinned lockfile/u);
});

test("the report CLI writes aggregate, sample and reviewed Markdown artifacts", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-scan-report-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const rows = [row("owner/one", 20, "deprecated"), row("owner/two", 14, "deprecated")];
  const { sample, ...aggregate } = summarize(rows, `ebb-repo-scan-${context.asOf}`);
  const reviews: Review[] = sample.map(({ id, repository }) => ({
    id,
    classification: "correct",
    evidence: `https://github.com/${repository}/blob/${sha}/package-lock.json#L1`,
  }));
  const results = join(dir, "results.jsonl");
  const lock = join(dir, "lock.json");
  const review = join(dir, "reviews.json");
  await Promise.all([
    writeFile(results, rows.map((item) => JSON.stringify(item)).join("\n")),
    writeFile(lock, JSON.stringify(context)),
    writeFile(review, JSON.stringify(reviews)),
  ]);
  const output = join(dir, "out");
  execFileSync(process.execPath, ["dist/tools/repo-scan/report.js", results, lock, output, context.asOf, review]);
  assert.deepEqual(JSON.parse(await readFile(join(output, "summary.json"), "utf8")), aggregate);
  assert.deepEqual(JSON.parse(await readFile(join(output, "sample.json"), "utf8")), sample);
  assert.equal(
    await readFile(join(output, "repo-scan-report.md"), "utf8"),
    renderReport({ ...aggregate, sample }, reviews, context),
  );
});
