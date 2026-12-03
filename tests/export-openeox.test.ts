import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegistryV2Rule } from "../src/registry.js";
import { exportOpenEoX } from "../tools/static-api/openeox.js";

const rule: RegistryV2Rule = {
  id: "test",
  ecosystem: "npm",
  purl: "pkg:npm/example",
  vers: "vers:npm/1.0.0",
  event: "end-of-life",
  title: "test",
  summary: "test",
  severity: "high",
  deadline: "2025-02-01",
  sources: [{ title: "Vendor", url: "https://example.test/", accessedAt: "2025-02-02" }],
  provenance: { observedAt: "2025-01-01", reviewedAt: "2025-02-02", reviewer: "test", method: "manual" },
};

test("OpenEoX publishes the evidence-backed end date and labels each experimental component document", () => {
  for (const [event, field] of [
    ["end-of-life", "end_of_life"],
    ["scheduled-end-of-life", "end_of_life"],
    ["end-of-support", "end_of_security_support"],
    ["end-of-active-support", "end_of_security_support"],
    ["end-of-extended-support", "end_of_security_support"],
    ["end-of-extended-support", "end_of_life"],
  ] as const) {
    const evidence = field === "end_of_life" ? { vendorSupportEnd: true } : { securitySupportEnd: true };
    assert.equal(exportOpenEoX(rule.purl, [{ ...rule, event }]), undefined);
    const doc = exportOpenEoX(rule.purl, [{ ...rule, event, "x-openeox": evidence }]);
    assert.equal(doc?.experimental, true);
    assert.equal(doc.specification.version, "1.0 CSD01");
    assert.equal(doc.specification.date, "2026-07-13");
    assert.equal(doc.records[0]?.vers, rule.vers);
    assert.equal(doc.records[0]?.core[field], "2025-02-01T00:00:00Z");
  }
  for (const event of ["removed", "deprecated"] as const)
    assert.equal(exportOpenEoX(rule.purl, [{ ...rule, event, "x-openeox": { vendorSupportEnd: true } }]), undefined);
  assert.equal(
    exportOpenEoX(rule.purl, [
      { ...rule, "x-openeox": { vendorSupportEnd: true } },
      { ...rule, deadline: "2025-03-01", "x-openeox": { securitySupportEnd: true } },
    ]),
    undefined,
  );
});
