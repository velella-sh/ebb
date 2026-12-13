import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { check } from "../../src/index.js";
import { supportedVersions } from "../../src/pick-version.js";

const AS_OF = "2026-12-13";

describe("supportedVersions release-line metadata and ltsOnly", () => {
  it("reports the start date and vendor LTS marker for a Node.js line", () => {
    const line = supportedVersions("node", { asOf: AS_OF }).lines.find((entry) => entry.id === "24.x");
    assert.equal(line?.releaseDate, "2025-05-06");
    assert.equal(line?.lts, true);
  });

  it("omits lts for a line the vendor does not designate", () => {
    const line = supportedVersions("node", { asOf: AS_OF }).lines.find((entry) => entry.id === "25.x");
    assert.equal(line?.releaseDate, "2025-10-15");
    assert.equal("lts" in (line ?? {}), false);
  });

  it("keeps the default result identical when ltsOnly is false or absent", () => {
    const base = supportedVersions("node", { asOf: AS_OF });
    assert.deepEqual(supportedVersions("node", { asOf: AS_OF, ltsOnly: false }), base);
  });

  it("recommends only an LTS line with ltsOnly", () => {
    const result = supportedVersions("node", { asOf: AS_OF, ltsOnly: true });
    const line = result.lines.find((entry) => entry.id === result.recommendation?.lineId);
    assert.equal(line?.lts, true);
  });

  it("recommends nothing, with a reason, when no line is eligible", () => {
    const result = supportedVersions("python", { asOf: AS_OF, ltsOnly: true });
    assert.equal(result.recommendation, null);
    assert.match(result.reason, /long-term support/);
    assert.ok(result.lines.length > 0);
  });

  it("does not change check() verdicts", () => {
    assert.equal(check("pkg:generic/nodejs", "18.20.4").status, "end-of-life");
  });
});
