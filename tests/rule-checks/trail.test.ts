import assert from "node:assert/strict";
import { test } from "node:test";

import { gateVersion } from "../../tools/rule-checks/gates.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import trail, { isAuxiliaryReviewChange } from "../../tools/rule-checks/trail.js";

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

test("editing only migration guidance keeps the existing verification", () => {
  const before = { id: "r", vers: "vers:npm/1", provenance: { checks: [] } };
  const after = { ...before, migration: { constraints: [] } } as unknown as RegistryV2Rule;
  assert.equal(isAuxiliaryReviewChange(before as never, after), true);
  assert.equal(isAuxiliaryReviewChange(before as never, { ...after, vers: "vers:npm/*" }), false);
});
