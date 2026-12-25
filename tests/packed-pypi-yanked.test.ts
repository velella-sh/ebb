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
const coveragePath = "metrics/coverage/pypi-yanked.json";
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "@velella/ebb";
import { createEbb } from "@velella/ebb/create";

const root = process.argv[2];
const metric = JSON.parse(readFileSync(join(root, "metrics/coverage/pypi-yanked.json"), "utf8"));
const snapshots = JSON.parse(
  readFileSync(join(root, "tests/importers/recordings/pypi-yanked/snapshots.json"), "utf8"),
);

const syntheticRule = {
  id: "python.package.example.yanked-1-0-0",
  ecosystem: "python",
  purl: "pkg:pypi/example",
  vers: "vers:pypi/1.0.0",
  event: "removed",
  title: "example 1.0.0 is yanked on PyPI",
  summary: "Synthetic withdrawn release fixture.",
  severity: "high",
  sources: [
    {
      title: "example PyPI Simple API file list",
      url: "https://pypi.org/simple/example/",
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
  observe(
    "requests-2.32.0-yanked",
    "positive",
    check("pkg:pypi/requests", "2.32.0"),
    "removed",
    "python.package.requests.yanked-2-32-0",
  ),
  observe(
    "pip-20.0-yanked-without-reason",
    "positive",
    check("pkg:pypi/pip", "20.0"),
    "removed",
    "python.package.pip.yanked-20-0",
  ),
  observe(
    "click-8.2.2-yanked",
    "positive",
    check("pkg:pypi/click", "8.2.2"),
    "removed",
    "python.package.click.yanked-8-2-2",
  ),
  observe("requests-2.32.2-neighbor-clear", "negative", check("pkg:pypi/requests", "2.32.2"), "ok", null),
  observe("pip-21.3-neighbor-clear", "negative", check("pkg:pypi/pip", "21.3"), "ok", null),
  observe("click-8.2.1-neighbor-clear", "negative", check("pkg:pypi/click", "8.2.1"), "no-data", null),
  observe("synthetic-unpromoted", "uncertain", synthetic.check("pkg:pypi/unpromoted", "1.0.0"), "no-data", null),
  observe(
    "synthetic-1.0.0-yanked",
    "positive",
    synthetic.check("pkg:pypi/example", "1.0.0"),
    "removed",
    syntheticRule.id,
  ),
  observe("synthetic-1.0.1-neighbor-clear", "negative", synthetic.check("pkg:pypi/example", "1.0.1"), "ok", null),
];

const unresolved = new Set(metric.unresolvedRecords.map(({ key }) => key));
assert.equal(unresolved.has("pkg:pypi/urllib3@2.0.1"), true);
const evidenceLinks = [
  ...new Set(metric.evidence.flatMap(({ url, archiveUrl }) => [url, ...(archiveUrl ? [archiveUrl] : [])])),
];
assert.ok(evidenceLinks.length > 0);
assert.ok(evidenceLinks.every((url) => url.startsWith("https://")));
assert.ok(
  metric.evidence.some(
    ({ ruleId, archiveUrl }) =>
      ruleId === "python.package.requests.yanked-2-32-0" &&
      archiveUrl?.startsWith("https://raw.githubusercontent.com/"),
  ),
);
assert.equal(metric.coverage.numerator, 9);
assert.equal(metric.coverage.denominator, 10);
assert.equal(metric.coverage.unknowns, 1);
assert.equal(metric.uniqueVerifiedFacts.growth, 9);
assert.equal(metric.precision.ratio, 1);
assert.equal(metric.replay.identicalOnRepeat, true);
assert.equal(snapshots.snapshots.length, 4);
assert.equal(snapshots.snapshots[0].files[0].yank.reason, "Wheel built from wrong commit");
assert.equal(snapshots.snapshots[1].files[0].yank.kind, "false");

console.log(JSON.stringify({
  cases,
  coverage: {
    path: "metrics/coverage/pypi-yanked.json",
    numerator: metric.coverage.numerator,
    denominator: metric.coverage.denominator,
    unknowns: metric.coverage.unknowns,
    evidenceLinks,
  },
}));
`;

describe("packed PyPI yanked reports verified withdrawn releases", () => {
  it("runs check() against the clean packed candidate and matching data and records coverage evidence", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-pypi-yanked-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-pypi-yanked-consumer", version: "1.0.0", private: true, type: "module" }),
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
      const positive = output.cases.find(({ id }) => id === "requests-2.32.0-yanked")!;
      assert.deepEqual(positive.ruleIds, ["python.package.requests.yanked-2-32-0"]);
      assert.ok(
        positive.sources.some((source) => {
          try {
            const parsed = new URL(source);
            return (
              parsed.protocol === "https:" && parsed.host === "pypi.org" && parsed.pathname === "/simple/requests/"
            );
          } catch {
            return false;
          }
        }),
      );
      assert.equal(output.coverage.path, coveragePath);
      assert.equal(output.coverage.numerator, 9);
      assert.equal(output.coverage.denominator, 10);
      assert.equal(output.coverage.unknowns, 1);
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
        schemaVersion: "ebb.pypi-yanked.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          coverage: coverageDigest,
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/pypi-yanked.json"))),
          baseline: sha256(readFileSync(resolve(repoRoot, "tests/importers/recordings/pypi-yanked/baseline.json"))),
          recording: sha256(readFileSync(resolve(repoRoot, "tests/importers/recordings/pypi-yanked/recording.json"))),
          snapshots: sha256(readFileSync(resolve(repoRoot, "tests/importers/recordings/pypi-yanked/snapshots.json"))),
          registry: sha256(readFileSync(resolve(repoRoot, "registry/python.json"))),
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
      const reportPath = join(tempRoot, "pypi-yanked-report.json");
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
      assert.equal(written.coverage.numerator, 9);
      assert.equal(written.coverage.denominator, 10);
      assert.equal(written.coverage.unknowns, 1);
      assert.ok(written.coverage.evidenceLinks.every((url) => url.startsWith("https://")));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
