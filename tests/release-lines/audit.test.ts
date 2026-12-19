import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import { auditReleaseLines } from "../../tools/rules/release-lines-audit.js";

function rule(id: string, vers: string, dates?: Record<string, string>, title = id): RegistryV2Rule {
  return {
    id,
    ecosystem: "container",
    purl: "pkg:docker/library/postgres",
    vers,
    title,
    summary: "PostgreSQL maintenance example",
    severity: "high",
    event: "end-of-life",
    provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
    sources: [{ title: "PostgreSQL support", url: "https://www.postgresql.org/support/versioning/" }],
    ...(dates ? { "x-release-line-deadlines": dates } : {}),
  };
}

test("lists grouped rules with and without dates and flags a misleading one-line title", () => {
  const audit = auditReleaseLines([
    rule("postgres.older", "vers:semver/<13.0.0", { "12": "2024-11-21" }),
    rule("postgres.below-11", "vers:semver/>=9.0.0|<11.0.0"),
    rule("postgres.13-and-older", "vers:semver/>=13.0.0|<14.0.0", undefined, "PostgreSQL 13 and older"),
    rule("postgres.singleton", "vers:semver/8.0.0"),
  ]);
  assert.deepEqual(audit.counts, { withDates: 1, withoutDates: 1 });
  assert.deepEqual(
    audit.grouped.map(({ id }) => id),
    ["postgres.older", "postgres.below-11"],
  );
  assert.deepEqual(audit.grouped[0]?.lineDates, { "12": "2024-11-21" });
  assert.deepEqual(
    audit.misleadingTitles.map(({ id }) => id),
    ["postgres.13-and-older"],
  );
});

test("the line audit CLI combines grouped rules and runtime coverage", async (t) => {
  const { toolWorkspace } = await import("../tool-workspace.js");
  const { readFileSync } = await import("node:fs");
  const { write, run } = toolWorkspace(t);
  write("registry/android.json", readFileSync("registry/android.json", "utf8"));
  const result = run("rules/release-lines-audit");
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.counts.withDates + report.counts.withoutDates, report.grouped.length);
  assert.ok(report.coverage);
});
