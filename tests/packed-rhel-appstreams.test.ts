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
const coveragePath = "metrics/coverage/rhel-appstreams.json";
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "@velella/ebb";

const root = process.argv[2];
const metric = JSON.parse(readFileSync(join(root, "metrics/coverage/rhel-appstreams.json"), "utf8"));
const snapshots = JSON.parse(
  readFileSync(join(root, "tests/importers/recordings/rhel-appstreams/snapshots.json"), "utf8"),
);
const redhat = (release, stream) => ({ distribution: "redhat", release, stream });
const distributionStatus = (result) =>
  result.supportContext.layers.find((layer) => layer.layer === "distribution");

const observe = (id, category, purl, version, options, expectedStatus, expectedClaim, sourceIncludes = []) => {
  const result = check(purl, version, options);
  assert.ok(result.supportContext, id);
  assert.equal(result.supportContext.snapshot.source, "bundled", id);
  const layer = distributionStatus(result);
  assert.equal(layer.status, expectedStatus, id);
  if (expectedClaim) {
    assert.ok(layer.claims.includes(expectedClaim), id + " claims " + layer.claims.join(","));
  } else {
    assert.deepEqual(layer.claims, [], id);
  }
  for (const source of layer.sources) {
    assert.ok(source.url.startsWith("https://"), id);
    assert.match(source.accessedAt, /^\\d{4}-\\d{2}-\\d{2}$/, id);
  }
  for (const expected of sourceIncludes) {
    assert.ok(layer.sources.some(({ url }) => url === expected), id + " source " + expected);
  }
  if (expectedStatus === "unknown") {
    assert.deepEqual(layer.conditions, [], id);
    assert.deepEqual(layer.sources, [], id);
  }
  return {
    id,
    category,
    purl,
    version,
    status: layer.status,
    claims: layer.claims,
    conditions: layer.conditions,
    sources: layer.sources.map(({ title, url, accessedAt }) => ({ title, url, accessedAt })),
    result: "pass",
  };
};

const appstreams = "https://access.redhat.com/support/policy/updates/rhel-app-streams-life-cycle";
const retiredRolling = "https://access.redhat.com/support/policy/updates/rhel-app-retired-rolling-streams";
const lifecycle = "https://access.redhat.com/product-life-cycles/api/v1/products?name=Red%20Hat%20Enterprise%20Linux";

const cases = [
  observe(
    "php-8.1-rhel9-retired",
    "positive",
    "pkg:rpm/redhat/php",
    "8.1.10-1.el9",
    { context: redhat("9", "8.1") },
    "end-of-life",
    "distro.redhat.appstream.rhel9.php.8.1.end-of-life",
    [appstreams],
  ),
  observe(
    "php-8.1-rhel9-before-retirement",
    "positive",
    "pkg:rpm/redhat/php",
    "8.1.10-1.el9",
    { asOf: "2024-01-01", context: redhat("9", "8.1") },
    "supported",
    "distro.redhat.appstream.rhel9.php.8.1.supported",
    [appstreams],
  ),
  observe(
    "php-8.2-rhel9-live-sibling",
    "positive",
    "pkg:rpm/redhat/php",
    "8.2.5-1.el9",
    { context: redhat("9", "8.2") },
    "supported",
    "distro.redhat.appstream.rhel9.php.8.2.supported",
    [appstreams],
  ),
  observe(
    "php-8.4-rhel10-alias",
    "positive",
    "pkg:rpm/redhat/php8.4",
    "8.4.0-1.el10",
    { context: redhat("10", "8.4") },
    "supported",
    "distro.redhat.appstream.rhel10.php.8.4.supported",
  ),
  observe(
    "postgresql-13-rhel9-full-life",
    "positive",
    "pkg:rpm/redhat/postgresql-server",
    "13.14-1.el9",
    { context: redhat("9", "13") },
    "supported",
    "distro.redhat.appstream.rhel9.postgresql.13.supported",
    [appstreams, lifecycle],
  ),
  observe(
    "go-1.26.7-rhel9-rolling",
    "positive",
    "pkg:rpm/redhat/go-toolset",
    "1.26.7-1.el9",
    { context: redhat("9", "1.26.7") },
    "supported",
    "distro.redhat.appstream.rhel9.go.1.26.7.supported",
    [appstreams, lifecycle],
  ),
  observe(
    "go-1.17.12-rhel9-retired-rolling",
    "positive",
    "pkg:rpm/redhat/go-toolset",
    "1.17.12-1.el9",
    { context: redhat("9", "1.17.12") },
    "end-of-life",
    "distro.redhat.appstream.rhel9.go.1.17.12.end-of-life",
    [retiredRolling],
  ),
  observe(
    "php-8.2.5-under-8.1-stream",
    "negative",
    "pkg:rpm/redhat/php",
    "8.2.5-1.el9",
    { context: redhat("9", "8.1") },
    "unknown",
    null,
  ),
  observe(
    "php-8.1-on-rhel10",
    "negative",
    "pkg:rpm/redhat/php",
    "8.1.10-1.el9",
    { context: redhat("10", "8.1") },
    "unknown",
    null,
  ),
  observe(
    "go-1.26.8-under-1.26.7-stream",
    "negative",
    "pkg:rpm/redhat/go-toolset",
    "1.26.8-1.el9",
    { context: redhat("9", "1.26.7") },
    "unknown",
    null,
  ),
  observe(
    "php-8.4-rhel9-after-deadline",
    "negative",
    "pkg:rpm/redhat/php",
    "8.4.0-1.el9",
    { asOf: "2029-06-01", context: redhat("9", "8.4") },
    "unknown",
    null,
  ),
  observe(
    "php-8.1-without-stream",
    "uncertain",
    "pkg:rpm/redhat/php",
    "8.1.10-1.el9",
    { context: { distribution: "redhat", release: "9" } },
    "unknown",
    null,
  ),
  observe(
    "php-8.1-wrong-distribution",
    "uncertain",
    "pkg:rpm/redhat/php",
    "8.1.10-1.el9",
    { context: { distribution: "ubuntu", release: "22.04", stream: "8.1" } },
    "unknown",
    null,
  ),
  observe(
    "dotnet-8.0-rhel8-unresolved",
    "uncertain",
    "pkg:rpm/redhat/dotnet-sdk-8.0",
    "8.0.0-1.el8",
    { context: redhat("8", "8.0") },
    "unknown",
    null,
  ),
  observe(
    "389-ds-1.4-rhel8-dependent",
    "uncertain",
    "pkg:rpm/redhat/389-ds-base",
    "1.4.3-1.el8",
    { context: redhat("8", "1.4") },
    "unknown",
    null,
  ),
];

const retired = cases.find(({ id }) => id === "php-8.1-rhel9-retired");
const live = cases.find(({ id }) => id === "php-8.2-rhel9-live-sibling");
assert.notEqual(retired.status, live.status);
const evidenceLinks = [...new Set(metric.evidence.flatMap(({ url }) => [url]))];
assert.ok(evidenceLinks.length > 0);
assert.ok(evidenceLinks.every((url) => url.startsWith("https://")));
assert.ok(evidenceLinks.includes(appstreams));
assert.ok(evidenceLinks.includes(lifecycle));
assert.ok(evidenceLinks.some((url) => url.includes("docs.redhat.com")));
assert.equal(metric.coverage.numerator, 11);
assert.equal(metric.coverage.denominator, 13);
assert.equal(metric.coverage.unknowns, 2);
assert.equal(metric.uniqueVerifiedFacts.growth, 11);
assert.equal(metric.precision.ratio, 1);
assert.equal(metric.replay.identicalOnRepeat, true);
assert.deepEqual(
  metric.unresolvedRecords.map(({ key }) => key),
  ["rhel8/dotnet/8.0", "rhel8/389-ds/1.4"],
);
assert.equal(snapshots.lifecycle.complete, true);
assert.equal(snapshots.historical.complete, true);
assert.equal(snapshots.constraints.complete, true);
assert.ok(
  snapshots.lifecycle.rows.some(
    (row) =>
      row.osMajor === "9" &&
      row.module === "go" &&
      row.notes.some((note) => /differs from data-order/.test(note)),
  ),
);
assert.ok(
  snapshots.historical.rows.some(
    (row) =>
      row.osMajor === "9" &&
      row.module === "go" &&
      row.stream === "1.17.12" &&
      row.notes.some((note) => /architectures/.test(note)),
  ),
);

console.log(JSON.stringify({
  cases,
  coverage: {
    path: "metrics/coverage/rhel-appstreams.json",
    numerator: metric.coverage.numerator,
    denominator: metric.coverage.denominator,
    unknowns: metric.coverage.unknowns,
    evidenceLinks,
  },
}));
`;

describe("packed RHEL Application Streams reports scoped stream support", () => {
  it("runs check(purl, version, { context }) against the clean packed candidate and matching data and records coverage evidence", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-rhel-appstreams-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-rhel-appstreams-consumer", version: "1.0.0", private: true, type: "module" }),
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
        cases: {
          id: string;
          category: string;
          purl: string;
          version: string;
          status: string;
          claims: string[];
          conditions: string[];
          sources: { title: string; url: string; accessedAt: string }[];
          result: string;
        }[];
        coverage: { path: string; numerator: number; denominator: number; unknowns: number; evidenceLinks: string[] };
      };
      assert.ok(output.cases.some(({ category }) => category === "positive"));
      assert.ok(output.cases.some(({ category }) => category === "negative"));
      assert.ok(output.cases.some(({ category }) => category === "uncertain"));
      assert.ok(output.cases.every(({ result }) => result === "pass"));
      const retired = output.cases.find(({ id }) => id === "php-8.1-rhel9-retired")!;
      const live = output.cases.find(({ id }) => id === "php-8.2-rhel9-live-sibling")!;
      assert.equal(retired.status, "end-of-life");
      assert.equal(live.status, "supported");
      assert.notEqual(retired.status, live.status);
      assert.ok(retired.sources.some(({ url }) => url.includes("rhel-app-streams-life-cycle")));
      const inherited = output.cases.find(({ id }) => id === "postgresql-13-rhel9-full-life")!;
      assert.match(inherited.conditions.join("\n"), /2032-05-31/u);
      assert.equal(output.coverage.path, coveragePath);
      assert.equal(output.coverage.numerator, 11);
      assert.equal(output.coverage.denominator, 13);
      assert.equal(output.coverage.unknowns, 2);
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
        schemaVersion: "ebb.rhel-appstreams.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          coverage: coverageDigest,
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/rhel-appstreams.json"))),
          baseline: sha256(readFileSync(resolve(repoRoot, "tests/importers/recordings/rhel-appstreams/baseline.json"))),
          recording: sha256(
            readFileSync(resolve(repoRoot, "tests/importers/recordings/rhel-appstreams/recording.json")),
          ),
          snapshots: sha256(
            readFileSync(resolve(repoRoot, "tests/importers/recordings/rhel-appstreams/snapshots.json")),
          ),
          registry: sha256(readFileSync(resolve(repoRoot, "registry/distro.json"))),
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
      const reportPath = join(tempRoot, "rhel-appstreams-report.json");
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
      assert.equal(written.coverage.numerator, 11);
      assert.equal(written.coverage.denominator, 13);
      assert.equal(written.coverage.unknowns, 2);
      assert.ok(written.coverage.evidenceLinks.every((url) => url.startsWith("https://")));
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(`rhel-appstreams acceptance report: ${JSON.stringify(written)}`);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
