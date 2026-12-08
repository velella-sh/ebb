import assert from "node:assert/strict";
import { test } from "node:test";
import { authorityTool, evidenceGateNames, gateVersion } from "../../src/evidence-gates.js";
import checkConfidence from "../../tools/rule-checks/confidence.js";

test("confidence lint rejects levels inconsistent with the recorded gates", () => {
  const at = "2026-12-08";
  const file = "registry/npm.json";
  const rule = {
    id: "npm.package.example.deprecated",
    provenance: {
      checks: [
        ...evidenceGateNames({}).map((check) => ({ check, result: "pass", at, tool: gateVersion })),
        { check: "claim-on-source", result: "skipped", at, tool: authorityTool },
      ],
    },
  };
  assert.match(checkConfidence({ file, rule, before: undefined }).issues?.[0]?.message ?? "", /Explicit/);
  assert.match(
    checkConfidence({ file, rule: { ...rule, confidence: "confirmed" }, before: rule }).issues?.[0]?.message ?? "",
    /disagrees with recorded gates \(likely\)/,
  );
  assert.deepEqual(checkConfidence({ file, rule: { ...rule, confidence: "likely" }, before: rule }).issues, []);
});
