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
const coveragePath = "metrics/coverage/npm-version-depth.json";
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "@velella/ebb";
import { createEbb } from "@velella/ebb/create";

const root = process.argv[2];
const metric = JSON.parse(readFileSync(join(root, "metrics/coverage/npm-version-depth.json"), "utf8"));

const syntheticRule = {
  id: "npm.package.example.patch.deprecated",
  ecosystem: "npm",
  purl: "pkg:npm/example",
  vers: "vers:npm/1.0.1",
  event: "deprecated",
  title: "example 1.0.1 is deprecated",
  summary: "Synthetic flagged middle patch notice.",
  severity: "medium",
  sources: [
    {
      title: "npm registry metadata",
      url: "https://registry.npmjs.org/example",
      accessedAt: "2026-12-22",
    },
  ],
  provenance: {
    observedAt: "2026-12-22",
    reviewedAt: "2026-12-22",
    reviewer: "ebb-gates@35",
    method: "manual",
  },
  confidence: "likely",
};
const synthetic = createEbb({ ecosystems: [[syntheticRule]] });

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
  observe("rimraf-4.0.0-flagged-patch", "positive", check("pkg:npm/rimraf", "4.0.0"), "deprecated", "npm.package.rimraf.major-4.deprecated"),
  observe("rimraf-4.3.0-last-flagged", "positive", check("pkg:npm/rimraf", "4.3.0"), "deprecated", "npm.package.rimraf.major-4.deprecated"),
  observe("rimraf-4.3.1-neighbor-clear", "negative", check("pkg:npm/rimraf", "4.3.1"), "ok", null),
  observe("rimraf-4.4.0-later-clear", "negative", check("pkg:npm/rimraf", "4.4.0"), "ok", null),
  observe("uuid-11.0.0-0-unflagged-prerelease", "negative", check("pkg:npm/uuid", "11.0.0-0"), "ok", null),
  observe("synthetic-1.0.1-flagged-patch", "positive", synthetic.check("pkg:npm/example", "1.0.1"), "deprecated", syntheticRule.id),
  observe("synthetic-1.0.0-neighbor-clear", "negative", synthetic.check("pkg:npm/example", "1.0.0"), "ok", null),
  observe("synthetic-1.0.2-neighbor-clear", "negative", synthetic.check("pkg:npm/example", "1.0.2"), "ok", null),
  observe("synthetic-1.0.1-rc.1-prerelease-clear", "negative", synthetic.check("pkg:npm/example", "1.0.1-rc.1"), "ok", null),
  observe("synthetic-unpromoted", "uncertain", synthetic.check("pkg:npm/unpromoted", "1.0.0"), "no-data", null),
];

const unresolved = new Set(metric.unresolvedRecords.map(({ key }) => key));
assert.equal(unresolved.has("pkg:npm/glob@12.0.0"), true);
const evidenceLinks = [...new Set(metric.evidence.flatMap(({ url, archiveUrl }) => [url, ...(archiveUrl ? [archiveUrl] : [])]))];
assert.ok(evidenceLinks.length > 0);
assert.ok(evidenceLinks.every((url) => url.startsWith("https://")));
assert.ok(metric.evidence.some(({ ruleId, archiveUrl }) => ruleId === "npm.package.rimraf.major-4.deprecated" && archiveUrl?.startsWith("https://raw.githubusercontent.com/")));
assert.equal(metric.coverage.numerator, 264);
assert.equal(metric.coverage.denominator, 273);
assert.equal(metric.coverage.unknowns, 9);
assert.equal(metric.uniqueVerifiedFacts.growth, 15);
assert.equal(metric.precision.ratio, 1);
assert.equal(metric.replay.identicalOnRepeat, true);

console.log(JSON.stringify({
  cases,
  coverage: {
    path: "metrics/coverage/npm-version-depth.json",
    numerator: metric.coverage.numerator,
    denominator: metric.coverage.denominator,
    unknowns: metric.coverage.unknowns,
    evidenceLinks,
  },
}));
`;

describe("packed npm version depth reports verified version-level deprecations", () => {
  it("runs check() against the clean packed candidate and matching data and records coverage evidence", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-npm-version-depth-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-npm-version-depth-consumer", version: "1.0.0", private: true, type: "module" }),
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
        coverage: { path: string; numerator: number; denominator: number; unknowns: number; evidenceLinks: string[] };
      };
      assert.ok(output.cases.some(({ category }) => category === "positive"));
      assert.ok(output.cases.some(({ category }) => category === "negative"));
      assert.ok(output.cases.some(({ category }) => category === "uncertain"));
      assert.ok(output.cases.every(({ result }) => result === "pass"));
      const positive = output.cases.find(({ id }) => id === "rimraf-4.0.0-flagged-patch")!;
      assert.deepEqual(positive.ruleIds, ["npm.package.rimraf.major-4.deprecated"]);
      assert.ok(
        positive.sources.some((source) => {
          try {
            const parsed = new URL(source);
            return (
              parsed.protocol === "https:" && parsed.host === "registry.npmjs.org" && parsed.pathname === "/rimraf"
            );
          } catch {
            return false;
          }
        }),
      );
      assert.equal(output.coverage.path, coveragePath);
      assert.equal(output.coverage.numerator, 264);
      assert.equal(output.coverage.denominator, 273);
      assert.equal(output.coverage.unknowns, 9);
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
        schemaVersion: "ebb.npm-version-depth.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          coverage: coverageDigest,
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/npm-version-depth.json"))),
          baseline: sha256(
            readFileSync(resolve(repoRoot, "tests/importers/recordings/npm-version-depth/baseline.json")),
          ),
          recording: sha256(
            readFileSync(resolve(repoRoot, "tests/importers/recordings/npm-version-depth/recording.json")),
          ),
          registryShard: sha256(readFileSync(resolve(repoRoot, "registry/shards/npm/05-platform-sunsets.json"))),
        },
        coverage: {
          path: coveragePath,
          url: `https://github.com/velella-sh/ebb/blob/main/${coveragePath}`,
          digest: coverageDigest,
          numerator: output.coverage.numerator,
          denominator: output.coverage.denominator,
          unknowns: output.coverage.unknowns,
          evidenceLinks: output.coverage.evidenceLinks,
        },
        cases: output.cases,
        result: "pass",
      };
      const reportPath = join(tempRoot, "npm-version-depth-report.json");
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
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
      assert.equal(written.coverage.numerator, 264);
      assert.equal(written.coverage.denominator, 273);
      assert.equal(written.coverage.unknowns, 9);
      assert.ok(written.coverage.evidenceLinks.every((url) => url.startsWith("https://")));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
