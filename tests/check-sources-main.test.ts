import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { main } from "../tools/sources/check-sources.js";

async function withFixture(run: (dir: string, base: string) => Promise<void>) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response("<html><head><title>Docs</title></head></html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    })) as typeof fetch;
  const base = "https://example.com";
  const dir = await mkdtemp(join(tmpdir(), "ebb-main-"));
  try {
    await writeFile(
      join(dir, "npm.json"),
      JSON.stringify({
        schemaVersion: "ebb.registry.v2",
        ecosystem: "npm",
        freshness: { maxReviewAgeDays: 30 },
        rules: [
          {
            id: "npm.package.sample.deprecated",
            ecosystem: "npm",
            purl: "pkg:npm/sample",
            vers: "vers:npm/*",
            event: "deprecated",
            title: "T",
            summary: "S",
            severity: "high",
            sources: [{ title: "Source", url: `${base}/page`, accessedAt: "2024-01-01" }],
            provenance: {
              observedAt: "2024-01-01",
              reviewedAt: "2024-01-02",
              reviewer: "maintainer",
              method: "manual",
            },
          },
        ],
      }),
    );
    await run(dir, base);
  } finally {
    globalThis.fetch = realFetch;
    await rm(dir, { recursive: true, force: true });
  }
}

test("main writes the report, summary and lock, and exits 1 for a failing category", async () => {
  await withFixture(async (dir) => {
    const out = join(dir, "report.json");
    const summary = join(dir, "summary.md");
    const lock = join(dir, "sources.lock.json");
    const stderr: string[] = [];
    const realErr = process.stderr.write.bind(process.stderr);
    const realOut = process.stdout.write.bind(process.stdout);
    process.stderr.write = ((chunk: string) => (stderr.push(String(chunk)), true)) as typeof process.stderr.write;
    process.stdout.write = (() => true) as typeof process.stdout.write;
    let code: number;
    try {
      code = await main([
        "--registry-dir",
        dir,
        "--lock",
        lock,
        "--out",
        out,
        "--summary",
        summary,
        "--update-lock",
        "--fail-on",
        "stale",
        "--now",
        "2026-10-15T12:00:00Z",
        "--timeout",
        "2000",
        "--concurrency",
        "1",
      ]);
    } finally {
      process.stderr.write = realErr;
      process.stdout.write = realOut;
    }
    assert.equal(code, 1);
    assert.match(stderr.join(""), /Needs review: stale/);
    assert.equal(JSON.parse(await readFile(out, "utf8")).stale.length, 1);
    assert.match(await readFile(summary, "utf8"), /Source freshness/);
    assert.equal(Object.keys(JSON.parse(await readFile(lock, "utf8")).sources).length, 1);
  });
});

test("main prints the summary to stdout and exits 0 when nothing fails", async () => {
  await withFixture(async (dir) => {
    const chunks: string[] = [];
    const realOut = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string) => (chunks.push(String(chunk)), true)) as typeof process.stdout.write;
    let code: number;
    try {
      code = await main(["--registry-dir", dir, "--lock", join(dir, "none.json"), "--now", "2026-10-15T12:00:00Z"]);
    } finally {
      process.stdout.write = realOut;
    }
    assert.equal(code, 0);
    assert.match(chunks.join(""), /Source freshness/);
  });
});

test("main rejects a lock file with an unsupported schema", async () => {
  await withFixture(async (dir) => {
    const lock = join(dir, "bad.lock.json");
    await writeFile(lock, JSON.stringify({ schemaVersion: "other", sources: {} }));
    await assert.rejects(main(["--registry-dir", dir, "--lock", lock]), /Unsupported source lock: other/);
  });
});

test("automatic issue management: covers repeat, update and automatic close", async () => {
  const { openDeadSourceIssues } = await import("../tools/sources/check-sources.js");
  const deadUrl = "https://example.com/broken";
  const entry = { url: deadUrl, reason: "HTTP 404", ruleIds: ["npm.package.foo.deprecated"] };

  const existingIssues: Array<{ number: number; title: string; body: string; state: string }> = [];
  const created: Array<{ title: string; body: string; labels: string[] }> = [];
  const updated: Array<{ number: number; body: string }> = [];
  const closed: Array<{ number: number; comment: string }> = [];

  let nextIssueNumber = 100;
  const mockRunner = {
    async listExisting() {
      return [...existingIssues];
    },
    async createIssue(issue: { title: string; body: string; labels: string[] }) {
      const num = ++nextIssueNumber;
      created.push(issue);
      existingIssues.push({ number: num, title: issue.title, body: issue.body, state: "OPEN" });
      return num;
    },
    async updateIssue(number: number, update: { body: string }) {
      updated.push({ number, body: update.body });
      const found = existingIssues.find((i) => i.number === number);
      if (found) found.body = update.body;
    },
    async closeIssue(number: number, comment: string) {
      closed.push({ number, comment });
      const found = existingIssues.find((i) => i.number === number);
      if (found) found.state = "CLOSED";
    },
  };

  const deadReport = {
    schemaVersion: "ebb.source-check.v1" as const,
    checkedAt: "2026-10-15T00:00:00Z",
    registries: 1,
    rules: 1,
    sources: 1,
    ok: 0,
    stale: [],
    duePromotion: [],
    unreachable: [entry],
    changed: [],
    blocked: [],
    unrecorded: [],
  };

  // 1. Initial run: creates issue
  const res1 = await openDeadSourceIssues(deadReport, mockRunner, { maxOpen: 5 });
  assert.equal(res1.opened.length, 1);
  assert.equal(created.length, 1);
  assert.equal(existingIssues.length, 1);

  // 2. Repeat run: issue already open with same key -> updates or skips, does not duplicate
  const res2 = await openDeadSourceIssues(deadReport, mockRunner, { maxOpen: 5 });
  assert.equal(res2.opened.length, 0);
  assert.equal(res2.updated.length, 1); // updated with latest body

  // 3. Update run: reason changes to HTTP 500
  const updatedReport = {
    ...deadReport,
    unreachable: [{ url: deadUrl, reason: "HTTP 500", ruleIds: ["npm.package.foo.deprecated"] }],
  };
  const res3 = await openDeadSourceIssues(updatedReport, mockRunner, { maxOpen: 5 });
  assert.equal(res3.opened.length, 0);
  assert.equal(res3.updated.length, 1);
  assert.match(updated.slice(-1)[0]?.body ?? "", /HTTP 500/);

  // 4. Automatic close: problem is gone (unreachable is now empty)
  const healthyReport = {
    ...deadReport,
    unreachable: [],
    ok: 1,
  };
  const res4 = await openDeadSourceIssues(healthyReport, mockRunner, { maxOpen: 5 });
  assert.equal(res4.closed.length, 1);
  assert.equal(closed.length, 1);
  assert.equal(closed[0]?.number, 101);
  assert.match(closed[0]?.comment ?? "", /reachable/);
  assert.equal(existingIssues[0]?.state, "CLOSED");
});
