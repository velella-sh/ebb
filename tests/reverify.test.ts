import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { RegistryV2Rule } from "../src/registry.js";
import { captureBody, evidenceReader, verifyRefresh } from "../tools/refresh-evidence.js";
import { withdrawalAttempt } from "../tools/refresh-retirement.js";
import { selectReviews } from "../tools/reverify.js";
import { gateVersion } from "../tools/rule-checks/gates.js";

const day = "2026-12-09";
const oldDay = "2026-12-08";
const url = "https://registry.npmjs.org/ebb-refresh-fixture";
const archiveUrl = `https://web.archive.org/web/20261208123456/${url}`;

const npmRule: RegistryV2Rule = {
  id: "npm.package.ebb-refresh-fixture.deprecated",
  ecosystem: "npm",
  purl: "pkg:npm/ebb-refresh-fixture",
  vers: "vers:npm/1.0.0",
  event: "deprecated",
  title: "Recorded deprecation of the fixture",
  summary: "The npm registry reports a package-wide deprecation.",
  severity: "low",
  confidence: "likely",
  confidenceNote: "The archived source had not been checked.",
  sources: [{ title: "npm registry", url, archiveUrl, archivedAt: oldDay, accessedAt: oldDay }],
  provenance: { observedAt: oldDay, reviewedAt: oldDay, reviewer: "fixture", method: "manual" },
};
const npmBody = (deprecated?: string) =>
  JSON.stringify({
    name: "ebb-refresh-fixture",
    ...(deprecated ? { deprecated } : {}),
    "dist-tags": { latest: "1.0.0" },
    versions: { "1.0.0": { name: "ebb-refresh-fixture", version: "1.0.0", ...(deprecated ? { deprecated } : {}) } },
  });

test("reverification prioritizes due dates and lets the remaining registry through after a failed attempt", () => {
  const oldest = { rule: npmRule, reviewDue: "2026-11-29" };
  const later = { rule: { ...npmRule, id: "later" }, reviewDue: "2026-12-31" };
  assert.deepEqual(selectReviews([later, oldest], {}, day, 1), [oldest]);
  assert.deepEqual(selectReviews([later, oldest], { [npmRule.id]: { day: oldDay } }, day, 1), [later]);
});

test("reverification advances past same-day results and retries unpublished changes on a later day", () => {
  const first = { rule: npmRule, reviewDue: "2026-12-09" };
  const second = { rule: { ...npmRule, id: "later" }, reviewDue: "2026-12-31" };
  const entries = [first, second];
  const tomorrow = "2026-12-10";
  const pending = { [npmRule.id]: { day, pending: true as const } };
  assert.deepEqual(selectReviews(entries, pending, day, 1), [second]);
  assert.deepEqual(selectReviews(entries, pending, tomorrow, 1), [first]);
  assert.deepEqual(selectReviews(entries, pending, tomorrow, 1, false), [second]);
  const published = { ...first, rule: { ...npmRule, provenance: { ...npmRule.provenance, reviewedAt: day } } };
  assert.deepEqual(selectReviews([published, second], pending, tomorrow, 1), [second]);
  const withdrawal = { [npmRule.id]: { day, withdrawal: "recorded-response-hash" } };
  assert.deepEqual(selectReviews(entries, withdrawal, day, 1), [second]);
  assert.deepEqual(selectReviews(entries, withdrawal, tomorrow, 1), [first]);
  assert.deepEqual(selectReviews(entries, withdrawal, tomorrow, 1, false), [first]);
});

test("PyPI evidence replay requests the official JSON status representation", async () => {
  const project = "https://pypi.org/simple/example/";
  const body = '{"name":"example","project-status":{"status":"archived"}}';
  const observe = evidenceReader(day, async (input, init) => {
    assert.equal(input, project);
    assert.equal(new Headers(init?.headers).get("Accept"), "application/vnd.pypi.simple.v1+json");
    return new Response(body);
  });
  assert.equal((await observe(project))?.body, body);
});

test("a withdrawal needs two different days and identical successful claim failures", () => {
  const first = captureBody(url, npmBody(), oldDay);
  const second = captureBody(url, npmBody(), day);
  const { attempt, retired } = withdrawalAttempt(npmRule, first, undefined, oldDay);
  assert.equal(retired, false);
  assert.equal(withdrawalAttempt(npmRule, second, attempt, day).retired, true);
  assert.equal(withdrawalAttempt(npmRule, first, attempt, oldDay).retired, false);
  assert.equal(withdrawalAttempt(npmRule, undefined, attempt, day).retired, false);
  assert.equal(withdrawalAttempt(npmRule, captureBody(url, "{}", day), attempt, day).retired, false);
  assert.equal(
    withdrawalAttempt(npmRule, captureBody(url, npmBody("Deprecated again"), day), attempt, day).retired,
    false,
  );
  assert.equal(withdrawalAttempt({ ...npmRule, deadline: oldDay }, second, attempt, day).retired, false);
});

test("refresh persists passing gates and preserves rule data when source evidence fails", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-reverify-"));
  try {
    await mkdir(join(root, "cases"));
    await mkdir(join(root, "registry"));
    const path = join(root, "registry/npm.json");
    await writeFile(
      path,
      JSON.stringify({
        schemaVersion: "ebb.registry.v2",
        ecosystem: "npm",
        rules: [npmRule],
      }),
    );
    await writeFile(
      join(root, "cases/npm.json"),
      JSON.stringify({
        cases: [
          { purl: npmRule.purl, version: "1.0.0", rules: [npmRule.id] },
          { purl: npmRule.purl, version: "2.0.0", rules: [] },
        ],
      }),
    );
    const before = await readFile(path, "utf8");
    const flag = npmBody("Use another package");
    const archive = captureBody(archiveUrl, flag, day);
    const held = await verifyRefresh(
      root,
      [structuredClone(npmRule)],
      day,
      new Map([
        [url, captureBody(url, npmBody(), day)],
        [archiveUrl, archive],
      ]),
    );
    assert.equal(held.passed, false);
    assert.equal(await readFile(path, "utf8"), before);
    const passed = await verifyRefresh(
      root,
      [structuredClone(npmRule)],
      day,
      new Map([
        [url, captureBody(url, flag, day)],
        [archiveUrl, archive],
      ]),
    );
    assert.equal(passed.passed, true, JSON.stringify(passed.gates));
    const updated = JSON.parse(await readFile(path, "utf8")).rules[0] as RegistryV2Rule;
    assert.equal(updated.provenance.reviewer, gateVersion);
    assert.equal(updated.confidence, "confirmed");
    assert.equal(updated.confidenceNote, undefined);
    assert.equal(updated.provenance.reviewedAt, day);
    assert.equal(updated.sources[0]?.accessedAt, day);
    assert.equal((await verifyRefresh(root, [updated], day, new Map(), false)).passed, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
