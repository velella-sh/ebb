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
const coveragePath = "metrics/coverage/nuget-version-history.json";
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "@velella/ebb";
import { createEbb } from "@velella/ebb/create";

const root = process.argv[2];
const metric = JSON.parse(readFileSync(join(root, "metrics/coverage/nuget-version-history.json"), "utf8"));
const snapshots = JSON.parse(
  readFileSync(join(root, "tests/importers/recordings/nuget-version-history/snapshots.json"), "utf8"),
);

const source = {
  title: "Example NuGet registration",
  url: "https://api.nuget.org/v3/registration5-gz-semver2/example/index.json",
  accessedAt: "2026-12-05",
};
const provenance = {
  observedAt: "2026-12-05",
  reviewedAt: "2026-12-05",
  reviewer: "ebb-gates@35",
  method: "manual",
};
const rule = (id, vers, replacement) => ({
  id,
  ecosystem: "dotnet",
  purl: "pkg:nuget/Example",
  vers,
  event: "deprecated",
  title: "Example is deprecated on NuGet",
  summary: "Synthetic version history fixture.",
  severity: "medium",
  replacement,
  sources: [source],
  provenance,
  confidence: "likely",
});
const synthetic = createEbb({
  ecosystems: [[
    rule("dotnet.package.example.deprecated-before-gap", "vers:nuget/>=1.0.0|<1.5.0", "NextA"),
    rule("dotnet.package.example.deprecated-after-gap", "vers:nuget/>1.5.0|<=2.0.0", "NextB"),
  ]],
});

const observe = (id, category, result, expectedStatus, expectedRuleId) => {
  assert.equal(result.status, expectedStatus, id);
  if (expectedRuleId) {
    assert.ok(result.matches.some(({ ruleId }) => ruleId === expectedRuleId), id);
  } else {
    assert.deepEqual(result.matches, [], id);
  }
  return {
    id,
    category,
    status: result.status,
    ruleIds: result.matches.map(({ ruleId }) => ruleId),
    sources: [...new Set(result.matches.flatMap(({ sources }) => sources.map(({ url }) => url)))],
    result: "pass",
  };
};

const cases = [
  observe(
    "xunit-2.9.3-deprecated",
    "positive",
    check("pkg:nuget/xunit", "2.9.3"),
    "deprecated",
    "dotnet.package.xunit.deprecated",
  ),
  observe("xunit-3.0.0-neighbor-clear", "negative", check("pkg:nuget/xunit", "3.0.0"), "ok", null),
  observe(
    "mvc-1.0.0-rc2-final-observed-not-promoted",
    "uncertain",
    check("pkg:nuget/Microsoft.AspNetCore.Mvc", "1.0.0-rc2-final"),
    "ok",
    null,
  ),
  observe(
    "synthetic-1.0.0-alternate-a",
    "positive",
    synthetic.check("pkg:nuget/Example", "1.0.0"),
    "deprecated",
    "dotnet.package.example.deprecated-before-gap",
  ),
  observe(
    "synthetic-2.0.0-alternate-b",
    "positive",
    synthetic.check("pkg:nuget/Example", "2.0.0"),
    "deprecated",
    "dotnet.package.example.deprecated-after-gap",
  ),
  observe("synthetic-1.5.0-unlisted-only", "negative", synthetic.check("pkg:nuget/Example", "1.5.0"), "ok", null),
];

const unresolved = new Set(metric.unresolvedRecords.map(({ key }) => key));
assert.equal(unresolved.has("pkg:nuget/microsoft.aspnetcore.mvc@1.0.0.0-rc2-final"), true);
assert.equal(
  metric.unresolvedRecords.filter(({ listed }) => !listed).length > 0,
  true,
);
const evidenceLinks = [
  ...new Set(metric.evidence.flatMap(({ url, archiveUrl }) => [url, ...(archiveUrl ? [archiveUrl] : [])])),
];
assert.ok(evidenceLinks.length > 0);
assert.ok(evidenceLinks.every((url) => url.startsWith("https://")));
assert.ok(metric.evidence.some(({ archiveUrl }) => archiveUrl?.startsWith("https://")));
assert.equal(metric.coverage.numerator, 204);
assert.equal(metric.coverage.denominator, 265);
assert.equal(metric.coverage.unknowns, 61);
assert.equal(metric.coverage.growth, 204);
assert.equal(metric.uniqueVerifiedFacts.growth, 204);
assert.equal(metric.precision.ratio, 1);
assert.equal(metric.replay.identicalOnRepeat, true);
assert.equal(metric.corrections.preserved, 1);
assert.equal(metric.corrections.withdrawn, 0);
assert.equal(metric.freshness.days <= metric.freshness.maxAgeDays, true);
assert.equal(snapshots.snapshots.length, 3);
assert.equal(snapshots.snapshots[1].complete, false);

console.log(JSON.stringify({
  cases,
  coverage: {
    path: "metrics/coverage/nuget-version-history.json",
    numerator: metric.coverage.numerator,
    denominator: metric.coverage.denominator,
    unknowns: metric.coverage.unknowns,
    growth: metric.coverage.growth,
    evidenceLinks,
  },
}));
`;

describe("packed NuGet version history preserves version-specific deprecations", () => {
  it("runs check() against the clean packed candidate and matching data and records coverage evidence", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-nuget-version-history-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-nuget-version-history-consumer", version: "1.0.0", private: true, type: "module" }),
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
        cases: { id: string; category: string; status: string; ruleIds: string[]; sources: string[]; result: string }[];
        coverage: {
          path: string;
          numerator: number;
          denominator: number;
          unknowns: number;
          growth: number;
          evidenceLinks: string[];
        };
      };
      assert.ok(output.cases.some(({ category }) => category === "positive"));
      assert.ok(output.cases.some(({ category }) => category === "negative"));
      assert.ok(output.cases.some(({ category }) => category === "uncertain"));
      assert.ok(output.cases.every(({ result }) => result === "pass"));
      const positive = output.cases.find(({ id }) => id === "xunit-2.9.3-deprecated")!;
      assert.deepEqual(positive.ruleIds, ["dotnet.package.xunit.deprecated"]);
      assert.ok(
        positive.sources.some((item) => {
          try {
            const parsed = new URL(item);
            return parsed.protocol === "https:" && parsed.host === "api.nuget.org";
          } catch {
            return false;
          }
        }),
      );
      assert.equal(output.coverage.path, coveragePath);
      assert.equal(output.coverage.numerator, 204);
      assert.equal(output.coverage.denominator, 265);
      assert.equal(output.coverage.unknowns, 61);
      assert.equal(output.coverage.growth, 204);
      assert.ok(output.coverage.evidenceLinks.length > 0);
      assert.ok(output.coverage.evidenceLinks.every((url) => url.startsWith("https://")));

      const coverageBytes = readFileSync(resolve(repoRoot, coveragePath));
      const coverageDigest = sha256(coverageBytes);
      const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      const runUrl =
        process.env.GITHUB_RUN_ID && process.env.GITHUB_REPOSITORY
          ? `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
          : null;
      const report = {
        schemaVersion: "ebb.nuget-version-history.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          coverage: coverageDigest,
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/nuget-version-history.json"))),
          baseline: sha256(
            readFileSync(resolve(repoRoot, "tests/importers/recordings/nuget-version-history/baseline.json")),
          ),
          recording: sha256(
            readFileSync(resolve(repoRoot, "tests/importers/recordings/nuget-version-history/recording.json")),
          ),
          snapshots: sha256(
            readFileSync(resolve(repoRoot, "tests/importers/recordings/nuget-version-history/snapshots.json")),
          ),
          registry: sha256(readFileSync(resolve(repoRoot, "registry/dotnet.json"))),
        },
        coverage: {
          path: coveragePath,
          url: `https://github.com/velella-sh/ebb/blob/main/${coveragePath}`,
          digest: coverageDigest,
          numerator: output.coverage.numerator,
          denominator: output.coverage.denominator,
          unknowns: output.coverage.unknowns,
          growth: output.coverage.growth,
          evidenceLinks: output.coverage.evidenceLinks,
        },
        cases: output.cases,
        result: "pass",
      };
      const reportPath = join(tempRoot, "nuget-version-history-report.json");
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(`nuget-version-history acceptance report: ${JSON.stringify(report)}`);
      const written = JSON.parse(readFileSync(reportPath, "utf8")) as typeof report;
      assert.equal(written.result, "pass");
      assert.equal(written.version, manifest.version);
      assert.equal(written.dataVersion, manifest.version);
      assert.match(written.commit, /^[a-f0-9]{40}$/u);
      assert.equal(
        written.runUrl === null || /^https:\/\/github\.com\/.+\/actions\/runs\/\d+$/u.test(written.runUrl),
        true,
      );
      for (const digest of Object.values(written.artifactDigests)) assert.match(digest, /^[a-f0-9]{64}$/u);
      assert.equal(written.coverage.digest, coverageDigest);
      assert.equal(written.coverage.url, `https://github.com/velella-sh/ebb/blob/main/${coveragePath}`);
      assert.equal(written.coverage.numerator, 204);
      assert.equal(written.coverage.denominator, 265);
      assert.equal(written.coverage.unknowns, 61);
      assert.ok(written.coverage.evidenceLinks.every((url) => url.startsWith("https://")));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
