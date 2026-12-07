import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { planIssues } from "../tools/accuracy/issues.js";
import { productIds } from "../tools/accuracy/fetch.js";

const compareScript = join(process.cwd(), "dist", "tools", "accuracy", "compare.js");
const issuesScript = join(process.cwd(), "dist", "tools", "accuracy", "issues.js");

test("compare cli rejects missing arguments and incomplete snapshots", async () => {
  const usage = spawnSync(process.execPath, [compareScript], { encoding: "utf8" });
  assert.notEqual(usage.status, 0);
  assert.match(usage.stderr, /Usage: node dist\/tools\/accuracy\/compare\.js/);

  const dir = await mkdtemp(join(tmpdir(), "ebb-compare-"));
  try {
    const snapshot = join(dir, "snapshot.json");
    await writeFile(snapshot, JSON.stringify({ fetchedAt: "2026-12-01", products: [] }));
    const missing = spawnSync(process.execPath, [compareScript, snapshot, join(dir, "r.json")], { encoding: "utf8" });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Snapshot missing/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("compare cli writes a report for an empty-cycle snapshot", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-compare-ok-"));
  try {
    const aliases = JSON.parse(await readFile("registry/aliases.json", "utf8"));
    const products = productIds(aliases).map((product) => ({
      product,
      sha256: "0".repeat(64),
      policy: null,
      cycles: [],
    }));
    const snapshot = join(dir, "snapshot.json");
    const report = join(dir, "report.json");
    await writeFile(snapshot, JSON.stringify({ fetchedAt: "2026-12-01", products }));
    const result = spawnSync(process.execPath, [compareScript, snapshot, report], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const parsed = JSON.parse(await readFile(report, "utf8"));
    assert.equal(parsed.products.length, products.length);
    assert.ok(Array.isArray(parsed.rows));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const row = (cycle: string, outcome: string, date = "2026-01-01") =>
  ({
    product: "node",
    cycle,
    field: "eol",
    ebb: [{ date, sources: [{ url: "https://e.test/a" }] }],
    upstream: "2026-02-02",
    ebbPolicy: "pol",
    upstreamPolicy: null,
    outcome,
  }) as never;

test("planIssues skips triaged, tracked and over-budget disagreements", () => {
  const rows = [row("1", "differ"), row("2", "differ"), row("3", "agree"), row("4", "differ")];
  const all = planIssues(rows, [], []);
  assert.equal(all.length, 3);
  assert.match(all[0]?.body ?? "", /\| Ebb \| 2026-01-01 \| https:\/\/e\.test\/a \|/);
  assert.match(all[0]?.body ?? "", /endoflife\.date \| 2026-02-02 \| Unavailable/);

  const triage = [{ product: "node", cycle: "1", field: "eol", ebb: "2026-01-01", upstream: "2026-02-02" }] as never;
  assert.equal(planIssues(rows, triage, []).length, 2);

  const previous = [
    { title: "t", body: all[0]?.body, state: "closed" },
    { title: "none", body: "no marker" },
  ];
  assert.equal(planIssues(rows, [], previous).length, 2);

  const open = Array.from({ length: 10 }, (_, i) => ({
    title: `t${i}`,
    body: `<!-- ebb-accuracy-disagreement: ${String(i).padStart(24, "0")} -->`,
    state: "OPEN",
  }));
  assert.equal(planIssues(rows, [], open).length, 0);
});

test("issues cli validates arguments and handles reports without disagreements", async () => {
  const usage = spawnSync(process.execPath, [issuesScript], { encoding: "utf8" });
  assert.notEqual(usage.status, 0);
  assert.match(usage.stderr, /Usage: node dist\/tools\/accuracy\/issues\.js/);

  const dir = await mkdtemp(join(tmpdir(), "ebb-issues-"));
  try {
    const report = join(dir, "report.json");
    await writeFile(report, JSON.stringify({ rows: [row("1", "agree")] }));
    const none = spawnSync(process.execPath, [issuesScript, report, "o/r"], { encoding: "utf8" });
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /No disagreements\./);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
