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
import { optimizeSupport } from "@velella/ebb";

globalThis.fetch = () => { throw new Error("support optimizer attempted network access"); };

const root = process.argv[2];
const cases = JSON.parse(readFileSync(join(root, "tests/conformance/support-optimizer/cases.json"), "utf8"));
const positive = JSON.parse(readFileSync(join(root, "tests/conformance/support-optimizer/positive.json"), "utf8"));
const asOf = cases.input.asOf;
const day = (offset) => new Date(Date.parse(asOf + "T00:00:00Z") + offset * 86400000).toISOString().slice(0, 10);
const windowForDays = (days) => ({ from: asOf, to: day(days - 1) });

const reproduced = optimizeSupport(cases.input);
assert.deepEqual(reproduced, positive);
assert.equal(reproduced.schemaVersion, "ebb.support-optimizer.v1");
assert.equal(reproduced.status, "feasible");
assert.equal(reproduced.best.guaranteedDays, 812);
assert.equal(reproduced.best.limitingComponent.purl, "pkg:pypi/django");
assert.equal(reproduced.best.limitingComponent.version, "5.2.8");
assert.equal(reproduced.best.limitingComponent.end, "2029-03-13");
assert.equal(reproduced.complete, false);
assert.ok(reproduced.ranked.some((tuple) => tuple.guaranteedDays === 729));
assert.equal(reproduced.unknown[0].reason, "unknown-end-date");

const components = (runtimeVersions) => [
  { purl: "pkg:generic/app", versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(900)] } },
  {
    purl: "pkg:generic/runtime",
    versions: runtimeVersions,
    current: "1.0.0",
    windows: Object.fromEntries(runtimeVersions.map((version) => [version, [windowForDays(version === "1.1.0" ? 812 : 729)]])),
  },
];
const compatibleTables = [{
  schemaVersion: "ebb.compat.v1",
  rows: [{
    subject: "pkg:generic/app",
    subjectVers: "vers:semver/1.0.0",
    requires: [{ purl: "pkg:generic/runtime", vers: "vers:semver/>=1.0.0|<2.0.0" }],
    kind: "documented",
    source: { url: "https://example.com/compatibility", title: "Example compatibility", accessedAt: asOf },
  }],
}];
const rejected = optimizeSupport({ asOf, minDays: 730, components: components(["1.0.0"]), tables: compatibleTables });
assert.equal(rejected.status, "infeasible");
assert.equal(rejected.complete, true);
assert.equal(rejected.best, null);
assert.equal(rejected.ranked[0].guaranteedDays, 729);
const replacement = optimizeSupport({ asOf, minDays: 730, components: components(["1.0.0", "1.1.0"]), tables: compatibleTables });
assert.equal(replacement.status, "feasible");
assert.equal(replacement.best.guaranteedDays, 812);
assert.deepEqual(replacement.best.limitingComponent, {
  purl: "pkg:generic/runtime",
  version: "1.1.0",
  end: day(812),
});
const unknownEnd = optimizeSupport({
  asOf,
  minDays: 730,
  components: [{
    purl: "pkg:generic/app",
    versions: ["1.0.0"],
    windows: { "1.0.0": [{ from: asOf, to: null }] },
  }],
  tables: [],
});
assert.equal(unknownEnd.best, null);
assert.equal(unknownEnd.complete, false);
assert.equal(unknownEnd.unknown[0].reason, "unknown-end-date");
const exhausted = optimizeSupport({
  asOf,
  minDays: 0,
  maxStates: 1,
  components: [{
    purl: "pkg:generic/app",
    versions: ["1.0.0"],
    windows: { "1.0.0": [windowForDays(812)] },
  }],
  tables: [],
});
assert.equal(exhausted.complete, false);
assert.equal(exhausted.visitedStates, 1);

const bundled = optimizeSupport({
  asOf,
  minDays: 730,
  components: [
    { purl: "pkg:npm/%40angular/core", versions: ["20.2.5"], windows: { "20.2.5": [windowForDays(812)] } },
    {
      purl: "pkg:generic/nodejs",
      versions: ["20.19.0", "22.12.0"],
      windows: { "20.19.0": [windowForDays(1000)], "22.12.0": [windowForDays(900)] },
    },
    { purl: "pkg:npm/typescript", versions: ["5.8.1"], windows: { "5.8.1": [windowForDays(900)] } },
    { purl: "pkg:npm/rxjs", versions: ["7.8.1"], windows: { "7.8.1": [windowForDays(800)] } },
  ],
});
assert.equal(bundled.status, "feasible");
assert.equal(bundled.complete, true);
assert.equal(bundled.best.guaranteedDays, 800);
assert.equal(bundled.best.limitingComponent.purl, "pkg:npm/rxjs");

console.log(JSON.stringify({
  schemaVersion: reproduced.schemaVersion,
  status: reproduced.status,
  bestDays: reproduced.best.guaranteedDays,
  limitingPurl: reproduced.best.limitingComponent.purl,
  limitingVersion: reproduced.best.limitingComponent.version,
  complete: reproduced.complete,
  unknownReason: reproduced.unknown[0].reason,
  rejectedBest: rejected.best,
  rejectedDays: rejected.ranked[0].guaranteedDays,
  replacementDays: replacement.best.guaranteedDays,
  replacementLimiting: replacement.best.limitingComponent.version,
  unknownEndReason: unknownEnd.unknown[0].reason,
  exhaustedComplete: exhausted.complete,
  bundledDays: bundled.best.guaranteedDays,
  bundledLimiting: bundled.best.limitingComponent.purl,
}));
`;

describe("packed package reproduces support-optimizer scenarios offline", () => {
  it("runs optimizeSupport() against the clean packed candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-support-optimizer-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({
          name: "ebb-support-optimizer-consumer",
          version: "1.0.0",
          private: true,
          type: "module",
        }),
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
        schemaVersion: string;
        status: string;
        bestDays: number;
        limitingPurl: string;
        limitingVersion: string;
        complete: boolean;
        unknownReason: string;
        rejectedBest: unknown;
        rejectedDays: number;
        replacementDays: number;
        replacementLimiting: string;
        unknownEndReason: string;
        exhaustedComplete: boolean;
        bundledDays: number;
        bundledLimiting: string;
      };
      assert.deepEqual(output, {
        schemaVersion: "ebb.support-optimizer.v1",
        status: "feasible",
        bestDays: 812,
        limitingPurl: "pkg:pypi/django",
        limitingVersion: "5.2.8",
        complete: false,
        unknownReason: "unknown-end-date",
        rejectedBest: null,
        rejectedDays: 729,
        replacementDays: 812,
        replacementLimiting: "1.1.0",
        unknownEndReason: "unknown-end-date",
        exhaustedComplete: false,
        bundledDays: 800,
        bundledLimiting: "pkg:npm/rxjs",
      });

      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const commit =
        process.env.GITHUB_SHA ??
        execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      const report = {
        schemaVersion: "ebb.support-optimizer.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          schema: sha256(readFileSync(resolve(repoRoot, "schemas/support-optimizer.v1.schema.json"))),
          cases: sha256(readFileSync(resolve(repoRoot, "tests/conformance/support-optimizer/cases.json"))),
          compatibilityTable: sha256(
            readFileSync(resolve(repoRoot, "registry/tables/javascript-compatibility.compat.json")),
          ),
        },
        cases: [
          { id: "django-python-812-days", category: "positive", result: "pass" },
          { id: "compatible-replacement-812-days", category: "positive", result: "pass" },
          { id: "bundled-angular-tuple-800-days", category: "positive", result: "pass" },
          { id: "729-days-below-minimum", category: "negative", result: "pass" },
          { id: "unknown-end-date", category: "uncertain", result: "pass" },
          { id: "exhausted-budget-incomplete", category: "uncertain", result: "pass" },
        ],
        result: "pass",
      };
      const reportPath = join(tempRoot, "support-optimizer-report.json");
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
      assert.ok(written.cases.some(({ category }) => category === "positive"));
      assert.ok(written.cases.some(({ category }) => category === "negative"));
      assert.ok(written.cases.some(({ category }) => category === "uncertain"));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
