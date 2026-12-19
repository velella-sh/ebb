import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getActiveDataSync } from "../../src/data-source.js";
import { setNodeLoaderProvider } from "../../src/data/load.js";
import { type SupportedVersionsResult, supportedVersions } from "../../src/pick-version.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { releaseLineFromVers, kubernetesRuleVersion, ruleCoversLineRange } from "../../src/rule-versions.js";

setNodeLoaderProvider(getActiveDataSync);

it("rejects inverted release lines, malformed API versions and unconstrained targets", () => {
  assert.throws(() => releaseLineFromVers("vers:npm/>=2.0.0|<1.0.0"), /not sorted/);
  assert.equal(kubernetesRuleVersion("invalid"), undefined);
  assert.equal(ruleCoversLineRange("vers:npm/>=1.0.0", "vers:npm/*"), false);
  assert.equal(ruleCoversLineRange("vers:npm/>=1.0.0", "vers:npm/1.0.0"), false);
});

function rule(
  fields: Pick<RegistryV2Rule, "id" | "vers" | "event"> & { deadline?: string; purl?: string },
): RegistryV2Rule {
  return {
    id: fields.id,
    ecosystem: "npm",
    purl: fields.purl ?? "pkg:npm/example",
    vers: fields.vers,
    event: fields.event,
    title: fields.id,
    summary: fields.id,
    severity: "high",
    ...(fields.deadline ? { deadline: fields.deadline } : {}),
    sources: [{ title: "Example", url: "https://example.com/rule" }],
    provenance: {
      observedAt: "2026-01-01",
      reviewedAt: "2026-01-01",
      reviewer: "test",
      method: "manual",
    },
  };
}

describe("release lines from VERS ranges", () => {
  it("names a semver major, a pypi minor, and every version", () => {
    assert.equal(releaseLineFromVers("vers:semver/>=20.0.0|<21.0.0")?.id, "20.x");
    assert.equal(releaseLineFromVers("vers:semver/>=11.0.0|<11.1.0")?.id, "11.0");
    assert.equal(releaseLineFromVers("vers:semver/>=10.0.0|<10.1.0")?.id, "10.0");
    assert.equal(releaseLineFromVers("vers:pypi/>=3.11|<3.12")?.id, "3.11");
    assert.equal(releaseLineFromVers("vers:npm/*")?.id, "*");
    assert.equal(releaseLineFromVers("vers:semver/<18.0.0"), undefined);
    assert.equal(releaseLineFromVers("vers:semver/>=20.0.0|<22.0.0"), undefined);
  });

  it("returns a typed empty answer for an unknown package", () => {
    const result: SupportedVersionsResult = supportedVersions("pkg:npm/not-a-real-ebb-package", {
      asOf: "2026-11-15",
    });
    assert.deepEqual(result.lines, []);
    assert.equal(result.complete, false);
    assert.equal(result.recommendation, null);
  });

  it("lists Node.js, Python, and the request package", () => {
    const node = supportedVersions("node", { asOf: "2026-11-15" });
    assert.equal(node.purl, "pkg:github/nodejs/node");
    const nodeIds = node.lines.map((line) => line.id);
    assert.deepEqual(nodeIds.slice(0, 3), ["0.8", "0.10", "0.12"]);
    assert.deepEqual(
      nodeIds.slice(3),
      Array.from({ length: 23 }, (_, offset) => `${offset + 4}.x`),
    );
    const node20 = node.lines.find((line) => line.id === "20.x");
    assert.equal(node20?.status, "ended");
    assert.equal(node20?.endDate, "2026-04-30");
    assert.equal(node20?.ruleId, "nodejs.runtime.eol-20");
    assert.equal(node.lines.find((line) => line.id === "22.x")?.event, "scheduled-end-of-life");

    const python = supportedVersions("python", { asOf: "2026-11-15" });
    assert.deepEqual(
      python.lines.slice(-5).map((line) => line.id),
      ["3.11", "3.12", "3.13", "3.14", "3.15"],
    );
    assert.equal(python.lines.find((line) => line.id === "3.11")?.endDate, "2027-10-31");

    const request = supportedVersions("pkg:npm/request", { asOf: "2026-11-15" });
    assert.equal(request.lines.length, 1);
    assert.equal(request.lines[0]?.id, "*");
    assert.equal(request.lines[0]?.status, "ended");
    assert.equal(request.lines[0]?.endDate, "2020-02-11");
    assert.equal(request.lines[0]?.ruleId, "npm.package.request.deprecated");
  });

  it("names .NET minor lines, including 10.0 and 11.0, from the registry", () => {
    const dotnet = supportedVersions("pkg:generic/dotnet", { asOf: "2026-11-15" });
    const ids = dotnet.lines.map((line) => line.id);
    assert.ok(ids.includes("10.0"));
    assert.ok(ids.includes("11.0"));
    assert.equal(ids.includes("11.x"), false);
    assert.equal(dotnet.lines.find((line) => line.id === "11.0")?.ruleId, "dotnet.runtime.end-of-support-11.0");
    assert.equal(dotnet.lines.find((line) => line.id === "10.0")?.ruleId, "dotnet.runtime.end-of-support-10.0");
    assert.deepEqual(ids.slice(-2), ["10.0", "11.0"]);
  });

  it("lists only recorded dates for release lines fully covered by a grouped rule", () => {
    const grouped = rule({
      id: "example.grouped",
      vers: "vers:semver/>=10.1.0|<14.0.0",
      event: "scheduled-end-of-life",
      deadline: "2030-01-01",
    });
    grouped["x-release-line-deadlines"] = {
      "10": "2023-01-01", // The lower bound excludes part of this line.
      "11": "2024-01-01",
      "13": "2027-01-01",
      "14": "2028-01-01", // Excluded by the upper bound.
    };
    const result = supportedVersions("pkg:npm/example", {
      asOf: "2026-11-15",
      rules: [grouped],
    });
    assert.deepEqual(
      result.lines.map(({ id, endDate, status, event }) => [id, endDate, status, event]),
      [
        ["11.x", "2024-01-01", "ended", "end-of-life"],
        ["13.x", "2027-01-01", "ending", "scheduled-end-of-life"],
      ],
    );
    assert.equal(result.lines[0]?.vers, "vers:semver/>=11.0.0|<12.0.0");
    assert.equal(result.lines[0]?.ruleId, grouped.id);
    assert.ok(result.notes.some((note) => note.includes("12.x")));
  });

  it("keeps the most serious event when two rules name one line", () => {
    const result = supportedVersions("pkg:npm/example", {
      asOf: "2026-11-15",
      rules: [
        rule({
          id: "example.scheduled",
          vers: "vers:semver/>=1.0.0|<2.0.0",
          event: "scheduled-end-of-life",
          deadline: "2027-01-01",
        }),
        rule({
          id: "example.ended",
          vers: "vers:semver/>=1.0.0|<2.0.0",
          event: "end-of-life",
          deadline: "2024-01-01",
        }),
      ],
    });
    assert.equal(result.lines.length, 1);
    assert.equal(result.lines[0]?.ruleId, "example.ended");
    assert.equal(result.lines[0]?.event, "end-of-life");
    assert.equal(result.lines[0]?.status, "ended");
  });
});
