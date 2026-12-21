import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "@velella/ebb";

const root = process.argv[2];
const cases = JSON.parse(readFileSync(join(root, "tests/conformance/support-context/cases.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(root, "tests/conformance/support-context/expected.json"), "utf8"));
const statusMap = (report) => Object.fromEntries(report.layers.map((layer) => [layer.layer, layer.status]));
const layers = (context, asOf = cases.asOf) => {
  const answer = check(cases.purl, cases.version, { asOf, context });
  assert.ok(answer.supportContext, "supportContext is required");
  return answer.supportContext;
};

const unknown = layers(cases.context);
assert.deepEqual(statusMap(unknown), cases.unknownEntitlement.layers);
assert.equal(unknown.query.context.entitlement, "unknown");
assert.equal(unknown.query.context.distribution, "ubuntu");
const distribution = unknown.layers.find((layer) => layer.layer === "distribution");
assert.equal(distribution.fixes.length, expected.fixCount);
assert.equal(distribution.fixes[0].advisory.id, expected.advisoryId);
assert.match(distribution.fixes[0].advisory.url, /^https:\\/\\//);
for (const layer of unknown.layers) {
  if (["supported", "end-of-life", "not-covered"].includes(layer.status)) {
    assert.ok(layer.sources.length > 0, layer.layer + " needs sources");
    assert.ok(layer.sources.every((source) => source.url.startsWith("https://") && /^\\d{4}-\\d{2}-\\d{2}$/.test(source.accessedAt)));
  }
}

const active = layers(cases.activeEntitlement.context);
assert.deepEqual(statusMap(active), cases.activeEntitlement.layers);
assert.equal(active.layers.find((layer) => layer.layer === "managed-service").status, "supported");
const legacy = layers(cases.legacyEntitlement.context);
assert.deepEqual(statusMap(legacy), cases.legacyEntitlement.layers);
assert.equal(legacy.layers.find((layer) => layer.layer === "commercial").status, "supported");
const inactive = layers(cases.inactiveEntitlement.context);
assert.deepEqual(statusMap(inactive), cases.inactiveEntitlement.layers);
assert.equal(inactive.layers.find((layer) => layer.layer === "managed-service").status, "not-covered");
const otherBuild = layers(cases.otherBuild.context);
assert.deepEqual(statusMap(otherBuild), cases.otherBuild.layers);
assert.equal(otherBuild.layers.find((layer) => layer.layer === "distribution").fixes ?? null, null);
const earlier = layers(cases.earlierDate.context, cases.earlierDate.asOf);
assert.deepEqual(statusMap(earlier), cases.earlierDate.layers);
assert.equal(earlier.layers.find((layer) => layer.layer === "upstream").status, "supported");

const qualified = check(cases.purlQualifiers, cases.version, { asOf: cases.asOf });
assert.ok(qualified.supportContext);
assert.equal(qualified.supportContext.query.context.entitlement, "active");
assert.equal(qualified.supportContext.layers.find((layer) => layer.layer === "managed-service").status, "supported");
let conflict = false;
try {
  check(cases.purlQualifiers, cases.version, { asOf: cases.asOf, context: cases.conflictContext });
} catch (error) {
  conflict = error?.name === "EbbError" && /conflict/i.test(error.message);
}
assert.equal(conflict, true);
const legacyResult = check(cases.purl, cases.version);
assert.equal("supportContext" in legacyResult, false);
const versionless = check(cases.purl, undefined, { context: cases.context });
assert.equal(versionless.version, null);
assert.equal("supportContext" in versionless, false);

console.log(JSON.stringify({
  snapshot: unknown.snapshot,
  query: unknown.query,
  positive: statusMap(active),
  negative: statusMap(inactive),
  uncertain: statusMap(unknown),
  fixCount: distribution.fixes.length,
  otherBuildFix: otherBuild.layers.find((layer) => layer.layer === "distribution").fixes ?? null,
  earlier: statusMap(earlier),
  legacyResultHasSupportContext: "supportContext" in legacyResult,
  conflictRejected: conflict,
}));
`;

describe("packed package reproduces support-context scenarios offline", () => {
  it("runs check(purl, version, { context }) against the clean packed candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-support-context-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-support-context-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const manifest = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs", repoRoot], { cwd: app, encoding: "utf8" }),
      ) as {
        snapshot: { source: string; version: string | null; contentDigest: string | null };
        query: { context: { entitlement: string } };
        positive: Record<string, string>;
        negative: Record<string, string>;
        uncertain: Record<string, string>;
        fixCount: number;
        otherBuildFix: unknown;
        earlier: Record<string, string>;
        legacyResultHasSupportContext: boolean;
        conflictRejected: boolean;
      };
      assert.equal(output.snapshot.source, "bundled");
      assert.equal(output.snapshot.version, manifest.version);
      assert.equal(output.query.context.entitlement, "unknown");
      assert.deepEqual(output.positive, {
        upstream: "end-of-life",
        distribution: "supported",
        "managed-service": "supported",
        commercial: "unknown",
      });
      assert.deepEqual(output.negative, {
        upstream: "end-of-life",
        distribution: "supported",
        "managed-service": "not-covered",
        commercial: "unknown",
      });
      assert.deepEqual(output.uncertain, {
        upstream: "end-of-life",
        distribution: "supported",
        "managed-service": "unknown",
        commercial: "unknown",
      });
      assert.equal(output.fixCount, 1);
      assert.equal(output.otherBuildFix, null);
      assert.equal(output.earlier.upstream, "supported");
      assert.equal(output.legacyResultHasSupportContext, false);
      assert.equal(output.conflictRejected, true);

      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const commit =
        process.env.GITHUB_SHA ??
        execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      const report = {
        schemaVersion: "ebb.support-context.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        snapshot: output.snapshot,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          distroRegistry: sha256(readFileSync(resolve(repoRoot, "registry/distro.json"))),
        },
        cases: [
          { id: "expired-upstream-and-downstream-fix", category: "positive", result: "pass" },
          { id: "exact-build-restriction", category: "negative", result: "pass" },
          { id: "omitted-entitlement-unknown", category: "uncertain", result: "pass" },
          { id: "legacy-and-conflict-validation", category: "negative", result: "pass" },
        ],
        result: "pass",
      };
      const reportPath = join(tempRoot, "support-context-report.json");
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
      const written = JSON.parse(readFileSync(reportPath, "utf8")) as {
        result: string;
        version: string;
        dataVersion: string;
        artifactDigests: { tarball: string; distroRegistry: string };
      };
      assert.equal(written.result, "pass");
      assert.equal(written.version, manifest.version);
      assert.equal(written.dataVersion, manifest.version);
      assert.match(written.artifactDigests.tarball, /^[a-f0-9]{64}$/u);
      assert.match(written.artifactDigests.distroRegistry, /^[a-f0-9]{64}$/u);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
