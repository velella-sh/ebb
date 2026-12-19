import assert from "node:assert/strict";
import { test } from "node:test";
import { stamp, transferAudit } from "../../tools/contrib/stamp.js";
import { gateVersion, commonGates } from "../../src/evidence-gates.js";

test("the bot stamps only verified rules and preserves surrounding registry bytes", () => {
  const at = "2026-12-19";
  const rule = {
    id: "npm.example",
    ecosystem: "npm",
    purl: "pkg:npm/example",
    vers: "vers:npm/*",
    event: "deprecated",
    severity: "low",
    title: "Example deprecated",
    summary: "Example is deprecated.",
    sources: [{ url: "https://registry.npmjs.org/example", title: "Registry", accessedAt: at }],
    provenance: { method: "manual", observedAt: at, reviewedAt: at, reviewer: "example", reviewers: ["prior"] },
  };
  const neighbor = JSON.stringify({ ...rule, id: "npm.other", purl: "pkg:npm/other" });
  const original = JSON.stringify({
    schemaVersion: "ebb.registry.v2",
    ecosystem: "npm",
    rules: [rule, JSON.parse(neighbor)],
  });
  const rules = JSON.parse(original).rules;
  const result = stamp(original, [rule.id], at, rules, (indexed) => {
    assert.equal(indexed, rules[0]);
    return commonGates.map((check) => ({ entry: { check, at, result: "pass", tool: gateVersion } }));
  });
  assert.ok(result.includes(neighbor));
  const { provenance } = JSON.parse(result).rules[0];
  assert.equal(provenance.reviewer, gateVersion);
  assert.deepEqual(provenance.reviewers, ["prior"]);
  assert.equal(provenance.method, "imported");
  assert.equal(provenance.importer, "contrib");
  assert.throws(
    () =>
      stamp(original, [rule.id], at, JSON.parse(original).rules, () => [
        { entry: { check: "claim-on-source", result: "fail", at, tool: gateVersion } },
      ]),
    /replay failed/,
  );
});

test("contribution transfers leave baseline coverage intact and only count a manual rule once", () => {
  const counts = { "existing-importer": 0, "machine-feed": 1, "vendor-locator": 0, "no-automatable-source": 0 };
  const audit = transferAudit(
    {
      baseline: 1,
      target: 2,
      baselineCounts: { ...counts },
      counts,
      at: "2026-12-01",
      measuredAt: "2026-12-01",
      adopted: [],
      remaining: [
        {
          id: "test",
          registry: "registry/test.json",
          source: "https://example.com",
          class: "machine-feed",
          evidence: "Manual",
        },
      ],
    },
    ["test"],
    "2026-12-19",
  );
  transferAudit(audit, ["test"], "2026-12-20");
  assert.equal(audit.counts["machine-feed"], 0);
  assert.equal(audit.baselineCounts["machine-feed"], 1);
  assert.equal(audit.remaining.length, 0);
  assert.equal(audit.adopted.length, 1);
  assert.equal(audit.adopted[0]?.importer, "contrib");
  assert.equal(audit.measuredAt, "2026-12-19");
});
