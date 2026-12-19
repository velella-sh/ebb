import type { RegistryV2Rule } from "../../src/registry.js";
export const rule: RegistryV2Rule = {
  id: "npm.example.eol",
  ecosystem: "npm",
  purl: "pkg:npm/example",
  vers: "vers:npm/>=1.0.0|<2.0.0",
  event: "end-of-life",
  title: "t",
  summary: "s",
  severity: "high",
  deadline: "2025-02-01",
  sources: [{ title: "Vendor", url: "https://example.test/eol", accessedAt: "2025-02-02" }],
  provenance: { observedAt: "2025-01-01", reviewedAt: "2025-02-02", reviewer: "test", method: "manual" },
  "x-cle": { terminal: true },
  "x-openeox": { vendorSupportEnd: true },
};
