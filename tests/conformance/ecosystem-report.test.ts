import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { packageRows, ROWS_FILE, type Row, summarize } from "../../tools/ecosystem-report/report.js";
import type { PackageRecord } from "../../tools/importers/registry-crawl.js";

const record = (name: string, version: string, date: string, requirements: Record<string, string> = {}) =>
  ({
    name,
    checked: "2026-12-26",
    versions: [[version, date]],
    lines: { [version.split(".")[0]!]: { version, dependencies: requirements } },
    resolution: { [version]: { requirements } },
  }) satisfies PackageRecord;

const rowsFor = async (extra: Record<string, string> = {}) => {
  const records = [
    record("app", "1.0.0", "2020-01-01", { a: "^1", b: "^1" }),
    record("a", "1.0.0", "2026-12-01", { old: "^1", ...extra }),
    record("b", "1.0.0", "2026-12-01", { old: "^1" }),
    record("old", "1.0.0", "2020-01-01"),
  ];
  return packageRows(async function* () {
    for (const entry of records) yield { registry: "npm" as const, record: entry };
  }, "2026-12-26");
};

test("a tree counts its old dependencies once and never its root", async () => {
  const { sampled, rows } = await rowsFor();
  assert.equal(sampled, 4);
  assert.deepEqual(
    rows.find((row) => row.name === "app"),
    { name: "app", version: "1.0.0", dependencies: 3, superseded: 0, quiet: 1, incomplete: false },
  );
  assert.deepEqual(summarize(rows), {
    resolved: 4,
    withDependencies: 3,
    withOldLine: 3,
    withSuperseded: 0,
    withQuietOnly: 3,
    incomplete: 0,
  });
});

test("a dependency outside the crawl marks every tree above it incomplete", async () => {
  const { rows } = await rowsFor({ "not-crawled": "^1" });
  assert.deepEqual(
    rows.filter((row) => row.incomplete).map((row) => row.name),
    ["a", "app"],
  );
});

test("the published numbers follow from the raw data and the page states them", () => {
  const summary = JSON.parse(readFileSync("metrics/ecosystem-report/npm.json", "utf8"));
  const pin = JSON.parse(readFileSync("metrics/ecosystem-report/pin.json", "utf8"));
  const rows: Row[] = gunzipSync(readFileSync(ROWS_FILE))
    .toString()
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const counts = summarize(rows);
  for (const [key, value] of Object.entries(counts)) assert.equal(summary[key], value, key);
  assert.equal(summary.sha256, pin.sha256);

  const page = readFileSync("docs/ecosystem-report.md", "utf8");
  for (const value of [summary.sampled, ...Object.values(counts)])
    assert.ok(page.includes(value.toLocaleString("en-US")), `the page lacks ${value}`);
  assert.match(page, /estimate/u);
  assert.ok(page.includes(summary.asOf));
  assert.ok(page.includes("npm-packages.jsonl.gz"));
});
