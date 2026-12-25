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
const coveragePath = "metrics/coverage/cargo-yanked.json";
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "@velella/ebb";
import { createEbb } from "@velella/ebb/create";

const root = process.argv[2];
const metric = JSON.parse(readFileSync(join(root, "metrics/coverage/cargo-yanked.json"), "utf8"));
const snapshots = JSON.parse(
  readFileSync(join(root, "tests/importers/recordings/cargo-yanked/snapshots.json"), "utf8"),
);

const syntheticRule = {
  id: "rust.crate.example.yanked",
  ecosystem: "rust",
  purl: "pkg:cargo/example",
  vers: "vers:cargo/1.0.0",
  event: "removed",
  title: "example 1.0.0 is yanked",
  summary: "Synthetic withdrawn version fixture.",
  severity: "medium",
  sources: [
    {
      title: "example versions in the crates.io sparse index",
      url: "https://index.crates.io/ex/am/example",
      accessedAt: "2026-12-22",
    },
  ],
  provenance: {
    observedAt: "2026-12-22",
    reviewedAt: "2026-12-22",
    reviewer: "ebb-gates@39",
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
  observe("bytes-1.6.0-yanked", "positive", check("pkg:cargo/bytes", "1.6.0"), "removed", "rust.crate.bytes.yanked"),
  observe("tower-0.4.9-yanked", "positive", check("pkg:cargo/tower", "0.4.9"), "removed", "rust.crate.tower.yanked"),
  observe("bytes-1.6.1-neighbor-clear", "negative", check("pkg:cargo/bytes", "1.6.1"), "ok", null),
  observe("tower-0.4.8-neighbor-clear", "negative", check("pkg:cargo/tower", "0.4.8"), "no-data", null),
  observe("tempfile-3.0.0-unpromoted", "uncertain", check("pkg:cargo/tempfile", "3.0.0"), "no-data", null),
  observe("bytes-99.9.0-restored-on-unyank", "uncertain", check("pkg:cargo/bytes", "99.9.0"), "ok", null),
  observe(
    "synthetic-1.0.0-yanked",
    "positive",
    synthetic.check("pkg:cargo/example", "1.0.0"),
    "removed",
    syntheticRule.id,
  ),
  observe("synthetic-1.0.1-neighbor-clear", "negative", synthetic.check("pkg:cargo/example", "1.0.1"), "ok", null),
];

const evidenceLinks = [
  ...new Set(metric.evidence.flatMap(({ url, archiveUrl }) => [url, ...(archiveUrl ? [archiveUrl] : [])])),
];
assert.ok(evidenceLinks.length > 0);
assert.ok(evidenceLinks.every((url) => url.startsWith("https://")));
assert.ok(
  metric.evidence.some(
    ({ ruleId, archiveUrl }) =>
      ruleId === "rust.crate.bytes.yanked" && archiveUrl?.startsWith("https://raw.githubusercontent.com/"),
  ),
);
assert.equal(metric.coverage.numerator, 34);
assert.equal(metric.coverage.denominator, 37);
assert.equal(metric.coverage.unknowns, 3);
assert.equal(metric.uniqueVerifiedFacts.growth, 34);
assert.equal(metric.precision.ratio, 1);
assert.equal(metric.replay.identicalOnRepeat, true);
assert.deepEqual(metric.corrections, {
  snapshots: 4,
  withdrawn: 1,
  reinstated: 1,
  changed: 0,
  added: 0,
  missing: 0,
  carried: 0,
  unchanged: 4,
});
assert.equal(snapshots.snapshots.length, 4);
assert.equal(snapshots.snapshots[1].records[0].yanked, true);
assert.equal(snapshots.snapshots[3].records[0].yanked, false);

console.log(JSON.stringify({
  cases,
  coverage: {
    path: "metrics/coverage/cargo-yanked.json",
    numerator: metric.coverage.numerator,
    denominator: metric.coverage.denominator,
    unknowns: metric.coverage.unknowns,
    evidenceLinks,
  },
}));
`;

describe("packed Cargo yanked reports verified withdrawn versions", () => {
  it("runs check() against the clean packed candidate and matching data and records coverage evidence", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-cargo-yanked-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-cargo-yanked-consumer", version: "1.0.0", private: true, type: "module" }),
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
      const positive = output.cases.find(({ id }) => id === "bytes-1.6.0-yanked")!;
      assert.deepEqual(positive.ruleIds, ["rust.crate.bytes.yanked"]);
      assert.ok(
        positive.sources.some((source) => {
          try {
            const parsed = new URL(source);
            return (
              parsed.protocol === "https:" && parsed.host === "index.crates.io" && parsed.pathname === "/by/te/bytes"
            );
          } catch {
            return false;
          }
        }),
      );
      assert.equal(output.coverage.path, coveragePath);
      assert.equal(output.coverage.numerator, 34);
      assert.equal(output.coverage.denominator, 37);
      assert.equal(output.coverage.unknowns, 3);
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
        schemaVersion: "ebb.cargo-yanked.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          coverage: coverageDigest,
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/cargo-yanked.json"))),
          baseline: sha256(readFileSync(resolve(repoRoot, "tests/importers/recordings/cargo-yanked/baseline.json"))),
          recording: sha256(readFileSync(resolve(repoRoot, "tests/importers/recordings/cargo-yanked/recording.json"))),
          snapshots: sha256(readFileSync(resolve(repoRoot, "tests/importers/recordings/cargo-yanked/snapshots.json"))),
          registry: sha256(readFileSync(resolve(repoRoot, "registry/rust.json"))),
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
      const reportPath = join(tempRoot, "cargo-yanked-report.json");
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
      assert.equal(written.coverage.numerator, 34);
      assert.equal(written.coverage.denominator, 37);
      assert.equal(written.coverage.unknowns, 3);
      assert.ok(written.coverage.evidenceLinks.every((url) => url.startsWith("https://")));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
