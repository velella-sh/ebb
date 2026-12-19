import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import rules from "../../src/data/ecosystems/rust.js";
import { stale } from "../../src/index.js";
import { hasArchiveReference } from "../../tools/sources/archive-reference.js";

const date = "2026-12-05";

test("the four frozen stale-rule entries have a recorded re-review and pinned archives", () => {
  const inventory = JSON.parse(readFileSync("metrics/coverage/top-gaps.json", "utf8")) as {
    rows: { kind: string; key: string }[];
  };
  const ids = inventory.rows.filter(({ kind }) => kind === "stale-rule").map(({ key }) => key);
  assert.equal(ids.length, 4);
  const reviewedRules = rules.filter(({ id }) => ids.includes(id));
  assert.equal(reviewedRules.length, ids.length);
  assert.deepEqual(stale({ asOf: date, rules: reviewedRules, maxReviewAgeDays: 45 }).stale, []);
  for (const { id, provenance, sources } of reviewedRules) {
    assert.ok(provenance.reviewedAt >= date, id);
    assert.ok(provenance.reviewers?.includes("arminazimi"), id);
    assert.ok(provenance.reviewers?.includes("codex-agent"), id);
    assert.ok(
      sources.every(({ archiveUrl, archivedAt }) => hasArchiveReference(archiveUrl, archivedAt)),
      id,
    );
  }
});
