import assert from "node:assert/strict";
import { test } from "node:test";

import trail from "../../tools/rule-checks/trail.js";

test("new rules with automated provenance still need passing evidence checks", () => {
  const day = "2026-12-05";
  const evidence = ["schema", "source-reachable", "archive-verified", "date-on-source"].map((check) => ({
    check,
    result: "pass",
    at: day,
  }));
  const provenance = { reviewer: "codex-agent", reviewers: ["codex-agent"], reviewedAt: day };
  const change = {
    file: "registry/kubernetes.json",
    before: undefined,
    rule: { id: "fixture", provenance: { ...provenance, checks: evidence } },
  };

  assert.deepEqual(trail(change).issues, []);
  const incomplete = { ...change, rule: { ...change.rule, provenance: { ...provenance, checks: evidence.slice(1) } } };
  assert.match(trail(incomplete).issues?.[0]?.message ?? "", /passing schema/);
});
