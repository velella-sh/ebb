import assert from "node:assert/strict";
import test from "node:test";
import { measure } from "../../tools/release/product-coverage.js";
import { reportFor, withEntry, type ReleaseEvidence } from "../../tools/release/record.js";

const evidence: ReleaseEvidence = {
  version: "0.2.5",
  commit: "a".repeat(40),
  dataVersion: "2026.12.14",
  tarballSha256: "b".repeat(64),
  rules: { total: 3, byRegistry: { npm: 3 } },
  precision: { baselineDisagreements: 1, candidateDisagreements: 1 },
  scorecard: {
    score: 7.5,
    commit: "c".repeat(40),
    date: "2026-12-07T00:00:00Z",
    record: "metrics/scorecard/after-0.2.5.json",
  },
  ciLinks: ["https://github.com/velella-sh/ebb/actions/runs/1"],
  recordedAt: "2026-12-14T00:00:00.000Z",
};

test("the report carries the commit, hash, data version, counts, precision and Scorecard", () => {
  const report = JSON.parse(reportFor(evidence));
  assert.equal(report.kind, "ebb-release-check-report");
  for (const key of ["commit", "tarballSha256", "dataVersion", "rules", "precision", "scorecard", "ciLinks"])
    assert.ok(key in report, key);
});

test("recording the same version twice keeps one entry", () => {
  const once = withEntry([{ date: "2026-12-04" }], { date: "2026-12-14" }, evidence);
  const twice = withEntry(once, { date: "2026-12-15" }, evidence);
  assert.equal(twice.length, 2);
  assert.equal((twice[1] as { date: string }).date, "2026-12-15");
});

test("0.3.1 and 0.3.2 keep the compact entry, later versions the full one", () => {
  for (const [version, full] of [
    ["0.3.1", false],
    ["0.3.2", false],
    ["0.3.3", true],
  ] as const) {
    const [entry] = withEntry([], {}, { ...evidence, version }) as { release: object }[];
    assert.equal("ciLinks" in entry!.release, full, version);
  }
});

test("product coverage counts each identity once and separates publication history from rules", () => {
  const catalog = {
    products: 3,
    categories: { lang: ["a", "b"], app: ["c"] },
    identities: { a: ["one", "two"], b: ["three"] },
  };
  const result = measure(catalog, new Set(["one", "two"]), new Set(["one", "three"]));
  assert.deepEqual(result.byCategory, [
    { category: "lang", products: 2, lifecycle: 1, historyOnly: 1, excluded: 0 },
    { category: "app", products: 1, lifecycle: 0, historyOnly: 0, excluded: 1 },
  ]);
  assert.deepEqual(result.covered, ["a"]);
  assert.deepEqual(result.historyOnlyProducts, ["b"]);
  assert.deepEqual(result.excluded, ["c"]);
  assert.throws(() => measure({ ...catalog, categories: { lang: ["a", "a", "b"] } }, new Set(), new Set()));
});
