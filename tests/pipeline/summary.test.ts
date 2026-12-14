import assert from "node:assert/strict";
import test from "node:test";
import { countingContext, summarize, validateSummary, withOutcome } from "../../tools/importers/kit/summary.js";
import type { DraftRegistry } from "../../tools/importers/types.js";

const drafts: DraftRegistry = {
  importer: "nodejs-schedule",
  ecosystem: "nodejs",
  observedAt: "2026-12-14T12:00:00.000Z",
  rules: [{}, {}, {}] as DraftRegistry["rules"],
  notes: [],
  observedPurls: ["pkg:a", "pkg:b", "pkg:c", "pkg:d"],
};

test("the counting context records requests and bytes but keeps no body", async () => {
  const { context, counter } = countingContext({
    now: new Date(0),
    fetchText: async (url) => (url.endsWith("a") ? "héllo" : "x"),
  });
  await context.fetchText("https://example.org/a");
  await context.fetchText("https://example.org/b");
  assert.deepEqual(counter, { requests: 2, bytes: 7 });
});

test("a weekly run summary carries every count and fills outcomes later", () => {
  const summary = summarize(drafts, { requests: 5, bytes: 1200 });
  assert.deepEqual(summary, {
    version: 1,
    importer: "nodejs-schedule",
    ecosystem: "nodejs",
    observedAt: "2026-12-14T12:00:00.000Z",
    requests: 5,
    bytes: 1200,
    candidates: 4,
    drafts: 3,
    promoted: 0,
    carried: 0,
    quarantined: 0,
    failedGates: 0,
  });
  assert.equal(withOutcome(summary, { promoted: 2, quarantined: 1 }).promoted, 2);
});

test("a summary rejects free text, extra keys and bad counts", () => {
  const good = summarize(drafts, { requests: 1, bytes: 1 });
  assert.throws(() => validateSummary({ ...good, body: "<html>" }), /unexpected shape/);
  assert.throws(() => validateSummary({ ...good, requests: -1 }), /requests/);
  assert.throws(() => validateSummary({ ...good, importer: "Not A Slug" }), /importer/);
  assert.throws(() => validateSummary(null), /unexpected shape/);
});
