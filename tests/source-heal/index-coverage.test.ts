import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import {
  type HealReport,
  SOURCE_HEAL_SCHEMA,
  applyHealToRegistry,
  formatHealPrBody,
  healDeadSource,
} from "../../tools/source-heal/index.js";

const OLD = "https://example.com/old";
const NEW = "https://example.com/new";
const rules = [{ id: "demo.rule", deadline: "2027-01-15", sources: [{ url: OLD }] }] as unknown as RegistryV2Rule[];

function response(body: string, init: { status?: number; url?: string } = {}): Response {
  const result = new Response(body, { status: init.status ?? 200 });
  if (init.url) Object.defineProperty(result, "url", { value: init.url });
  return result;
}

const wayback = (snapshot: string) =>
  Response.json({
    archived_snapshots: {
      closest: { available: true, url: snapshot, timestamp: "20260101120000", status: "200" },
    },
  });

test("healDeadSource relocates when the redirect target carries the deadline", async () => {
  const report = await healDeadSource(OLD, rules, [{ timestamp: "t", error: "HTTP 404" }], {
    fetchFn: async () => response("deadline: January 15, 2027 / 2027-01-15", { url: NEW }),
  });
  assert.equal(report.decision, "relocate");
  assert.equal(report.candidate?.url, NEW);
  assert.deepEqual(report.ruleIds, ["demo.rule"]);
  assert.equal(report.failures.length, 1);
});

test("healDeadSource falls back to a Wayback snapshot that contains the deadline", async () => {
  const snapshot = "https://web.archive.org/web/20260101120000/https://example.com/old";
  const report = await healDeadSource(OLD, rules, undefined, {
    fetchFn: async (input) => {
      const url = String(input);
      if (url.includes("wayback/available")) return wayback(snapshot);
      if (url === snapshot) return response("Retired on 2027-01-15");
      return response("gone", { status: 404 });
    },
  });
  assert.equal(report.decision, "archive");
  assert.equal(report.candidate?.method, "wayback-availability");
  assert.equal(report.candidate?.archivedAt, "2026-01-01");
});

test("healDeadSource archives without a deadline and stays unresolved with no evidence", async () => {
  const snapshot = "https://web.archive.org/web/20260101120000/https://example.com/old";
  const plain = [{ id: "x", sources: [{ url: OLD }] }] as unknown as RegistryV2Rule[];
  const archived = await healDeadSource(OLD, plain, [], {
    token: "t",
    fetchFn: async (input) =>
      String(input).includes("wayback/available") ? wayback(snapshot) : response("gone", { status: 404 }),
  });
  assert.equal(archived.decision, "archive");

  const unresolved = await healDeadSource(OLD, rules, [], {
    fetchFn: async () => response("{}", { status: 404 }),
  });
  assert.equal(unresolved.decision, "unresolved");
  assert.equal(unresolved.candidate, null);
});

test("formatHealPrBody mentions the issue only when given", () => {
  const report: HealReport = {
    schemaVersion: SOURCE_HEAL_SCHEMA,
    healedAt: "2026-12-07T00:00:00.000Z",
    oldUrl: OLD,
    failures: [],
    candidate: null,
    decision: "unresolved",
  };
  assert.match(formatHealPrBody(report, 12), /Fixes #12/);
  assert.doesNotMatch(formatHealPrBody(report), /Fixes #/);
});

test("applyHealToRegistry rewrites matching sources only for actionable decisions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-heal-"));
  try {
    await mkdir(dir, { recursive: true });
    const registry = {
      rules: [
        { id: "a", sources: [{ url: OLD }, { url: "https://example.com/keep" }], noDeadline: { source: OLD } },
        { id: "b", sources: [{ url: OLD }], "x-release-line-sources": { "1": OLD, "2": "https://example.com/keep" } },
      ],
    };
    const file = join(dir, "demo.json");
    await writeFile(file, JSON.stringify(registry));
    await writeFile(join(dir, "notes.txt"), "ignored");
    const base: Omit<HealReport, "candidate" | "decision"> = {
      schemaVersion: SOURCE_HEAL_SCHEMA,
      healedAt: "2026-12-07T00:00:00.000Z",
      oldUrl: OLD,
      failures: [],
    };

    const none = await applyHealToRegistry({ ...base, candidate: null, decision: "unresolved" }, dir);
    assert.deepEqual(none.modifiedFiles, []);

    const archive = await applyHealToRegistry(
      {
        ...base,
        decision: "archive",
        candidate: {
          type: "archive",
          url: "https://web.archive.org/x",
          method: "m",
          dateFound: true,
          archivedAt: "2026-01-01",
        },
      },
      dir,
    );
    assert.deepEqual(archive.modifiedFiles, [file]);
    let saved = JSON.parse(await readFile(file, "utf8"));
    assert.equal(saved.rules[0].sources[0].archiveUrl, "https://web.archive.org/x");
    assert.equal(saved.rules[0].sources[0].archivedAt, "2026-01-01");

    const relocate = await applyHealToRegistry(
      { ...base, decision: "relocate", candidate: { type: "relocated", url: NEW, method: "m", dateFound: true } },
      dir,
    );
    assert.equal(relocate.modifiedFiles.length, 1);
    saved = JSON.parse(await readFile(file, "utf8"));
    assert.equal(saved.rules[0].sources[0].url, NEW);
    assert.equal(saved.rules[0].noDeadline.source, NEW);
    assert.deepEqual(saved.rules[1]["x-release-line-sources"], { "1": NEW, "2": "https://example.com/keep" });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
