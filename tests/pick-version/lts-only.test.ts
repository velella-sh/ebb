import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getActiveDataSync } from "../../src/data-source.js";
import { setNodeLoaderProvider } from "../../src/data/load.js";
import { check } from "../../src/index.js";
import { supportedVersions } from "../../src/pick-version.js";
import type { RegistryV2Rule } from "../../src/registry.js";

setNodeLoaderProvider(getActiveDataSync);

const AS_OF = "2026-12-13";

function rule(line: string, deadline: string, extra: Partial<RegistryV2Rule> = {}): RegistryV2Rule {
  return {
    id: `example.eol-${line}`,
    ecosystem: "npm",
    purl: "pkg:npm/example",
    vers: `vers:semver/>=${line}.0.0|<${Number(line) + 1}.0.0`,
    event: "scheduled-end-of-life",
    title: line,
    summary: line,
    severity: "low",
    deadline,
    ...extra,
    sources: [{ title: "Example", url: "https://example.com/rule" }],
    provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
  };
}

const lts = rule("20", "2028-04-30", { releaseDate: "2023-04-18", lts: true });
const plain = rule("21", "2030-04-30", { releaseDate: "2023-10-17" });

describe("supportedVersions release-line metadata and ltsOnly", () => {
  it("reports the start date and vendor LTS marker, and omits lts when undesignated", () => {
    const { lines } = supportedVersions("pkg:npm/example", { asOf: AS_OF, rules: [lts, plain] });
    assert.equal(lines.find((line) => line.id === "20.x")?.releaseDate, "2023-04-18");
    assert.equal(lines.find((line) => line.id === "20.x")?.lts, true);
    assert.equal(lines.find((line) => line.id === "21.x")?.releaseDate, "2023-10-17");
    assert.equal("lts" in (lines.find((line) => line.id === "21.x") ?? {}), false);
  });

  it("keeps the default result identical when ltsOnly is false or absent", () => {
    const base = supportedVersions("pkg:npm/example", { asOf: AS_OF, rules: [lts, plain] });
    assert.deepEqual(supportedVersions("pkg:npm/example", { asOf: AS_OF, rules: [lts, plain], ltsOnly: false }), base);
    assert.equal(base.recommendation?.lineId, "21.x");
  });

  it("recommends only an LTS line with ltsOnly", () => {
    const result = supportedVersions("pkg:npm/example", { asOf: AS_OF, rules: [lts, plain], ltsOnly: true });
    assert.equal(result.recommendation?.lineId, "20.x");
  });

  it("recommends nothing, with a reason, when no line is eligible", () => {
    const result = supportedVersions("pkg:npm/example", { asOf: AS_OF, rules: [plain], ltsOnly: true });
    assert.equal(result.recommendation, null);
    assert.match(result.reason, /long-term support/);
    assert.equal(result.lines.length, 1);
  });

  it("does not change check() verdicts", () => {
    assert.equal(check("pkg:generic/nodejs", "18.20.4").status, "end-of-life");
  });
});
