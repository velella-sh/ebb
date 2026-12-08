import assert from "node:assert/strict";
import { test } from "node:test";

import { gateVersion } from "../../tools/rule-checks/gates.js";
import trail from "../../tools/rule-checks/trail.js";

test("the changed-rule preflight requires the current machine reviewer on new rules", () => {
  const change = {
    file: "registry/kubernetes.json",
    before: undefined,
    rule: {
      id: "fixture",
      provenance: {
        reviewer: "codex-agent",
        reviewedAt: "2026-12-05",
        checks: [] as { check: string; result: string; at: string; tool: string }[],
      },
    },
  };
  assert.match(trail(change).issues?.[0]?.message ?? "", /needs a review by ebb-gates@/);
  change.rule.provenance.reviewer = gateVersion;
  assert.ok(trail(change).issues?.length, "the current reviewer name alone is insufficient");
  change.rule.provenance.checks.push({ check: "schema", result: "pass", at: "2026-12-05", tool: gateVersion });
  assert.deepEqual(trail(change).issues ?? [], []);
});
