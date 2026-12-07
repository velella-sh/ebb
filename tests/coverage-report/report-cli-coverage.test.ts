import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { buildCoverage, renderCoverage } from "../../tools/coverage/report.js";
import { asOf, dataVersion, rule } from "./fixture.js";

const script = resolve("dist/tools/coverage/report.js");
const checkout = "a".repeat(40);

const cli = (args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

test("the CLI refuses incomplete or malformed arguments before reading any data", () => {
  const complete = [
    "--as-of",
    asOf,
    "--data-version",
    dataVersion,
    "--sha256",
    "0".repeat(64),
    "--bundle",
    "bundle.json",
    "--signature",
    "bundle.sig",
    "--checkout",
    checkout,
    "--out",
    "out",
  ];
  const without = (flag: string) => {
    const index = complete.indexOf(flag);
    return complete.filter((_, position) => position !== index && position !== index + 1);
  };
  const swapped = (flag: string, value: string) => complete.map((item, i) => (complete[i - 1] === flag ? value : item));
  for (const args of [
    [],
    without("--as-of"),
    without("--data-version"),
    without("--sha256"),
    without("--bundle"),
    without("--signature"),
    without("--checkout"),
    without("--out"),
    swapped("--as-of", "tomorrow"),
    swapped("--checkout", "not-a-commit"),
  ]) {
    const result = cli(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /Expected --as-of YYYY-MM-DD --data-version VERSION/u);
  }
});

test("the CLI rejects a bundle whose digest differs from the pinned SHA-256", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-report-cli-"));
  try {
    await writeFile(join(dir, "bundle.json"), "{}");
    await writeFile(join(dir, "bundle.sig"), "signature");
    await writeFile(join(dir, "release-log.jsonl"), "");
    await writeFile(join(dir, "release-log.jsonl.sigstore.json"), "{}");
    const actual = createHash("sha256").update("{}").digest("hex");
    const result = cli([
      "--as-of",
      asOf,
      "--data-version",
      dataVersion,
      "--sha256",
      actual.replace(/^./u, actual.startsWith("0") ? "1" : "0"),
      "--bundle",
      join(dir, "bundle.json"),
      "--signature",
      join(dir, "bundle.sig"),
      "--checkout",
      checkout,
      "--out",
      join(dir, "out"),
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Site data release SHA-256 mismatch/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const baseInputs = {
  asOf,
  dataVersion,
  bundleSha256: "1".repeat(64),
  checkout,
  lockSha256: "2".repeat(64),
  runtimes: [],
  freshness: { nodejs: 90 },
};

test("coverage summaries handle missing sources, future reviews and archived evidence", () => {
  const withArchive = rule("archived", {
    deadline: "2020-01-01",
    sources: [{ title: "Vendor", url: "https://vendor.example.com/a", archiveUrl: "https://archive.example/a" }],
  });
  const lockedArchive = rule("locked", {
    ecosystem: "python",
    purl: "pkg:generic/python",
    deadline: "2999-01-01",
    sources: [{ title: "Vendor", url: "https://vendor.example.com/b" }],
    provenance: { observedAt: "2025-10-01", reviewedAt: "2999-01-01", reviewer: "fixture", method: "manual" },
  });
  const report = buildCoverage({
    ...baseInputs,
    rules: [withArchive, lockedArchive],
    sourceLock: {
      "https://vendor.example.com/b": {
        checkedAt: "2026-11-01",
        status: "ok",
        archiveUrl: "https://archive.example/b",
      },
      "https://vendor.example.com/a": { checkedAt: "2999-01-01", status: "unreachable" },
    },
    requests: [],
  });
  assert.equal(report.totals.rules, 2);
  assert.equal(report.totals.archivedSources, 2);
  assert.equal(report.totals.futureDated, 1);
  assert.equal(report.totals.reviewsWithDates, 1);
  assert.deepEqual(report.totals.bySourceStatus, { ok: 1, unknown: 1 });
  assert.deepEqual(
    report.ecosystems.map((row) => row.ecosystem),
    ["nodejs", "python"],
  );
  const markdown = renderCoverage(report, [report.headline]);
  assert.match(markdown, /Open product requests were unavailable|recorded gaps/u);
  assert.match(markdown, /\| python \| 1 \| 1 \|/u);
});

test("the median review age averages the middle pair for an even number of dated reviews", () => {
  const dated = (id: string, reviewedAt: string) =>
    rule(id, { provenance: { observedAt: "2025-10-01", reviewedAt, reviewer: "fixture", method: "manual" } });
  const report = buildCoverage({
    ...baseInputs,
    rules: [dated("a", "2026-11-26"), dated("b", "2026-11-24"), dated("c", "2026-11-18"), dated("d", "2026-11-08")],
    sourceLock: {},
  });
  assert.equal(report.totals.medianReviewDays, (4 + 10) / 2);
  const empty = buildCoverage({ ...baseInputs, rules: [], sourceLock: {} });
  assert.equal(empty.totals.medianReviewDays, null);
});
