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
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { documentedSupport, requirementsOf, supports } from "@velella/ebb/compat";

const root = process.argv[2];
const cases = JSON.parse(readFileSync(join(root, "tests/conformance/python-compatibility/cases.json"), "utf8"));
const positive = JSON.parse(readFileSync(join(root, "tests/conformance/python-compatibility/positive.json"), "utf8"));
const subject = cases.subject;
const runtime = cases.runtime;
const rows = requirementsOf(subject, positive.query.version);
assert.ok(rows.some(({ kind }) => kind === "documented"));
assert.ok(rows.some(({ kind }) => kind === "declared"));

const results = cases.cases.map((vector) => {
  const doc = documentedSupport(subject, vector.version, runtime, vector.runtimeVersion);
  const all = supports(subject, vector.version, runtime, vector.runtimeVersion);
  const declared = supports(subject, vector.version, runtime, vector.runtimeVersion, { evidence: "declared" });
  return {
    version: vector.version,
    runtimeVersion: vector.runtimeVersion,
    documented: doc.status,
    documentedKind: "row" in doc ? doc.row.kind : null,
    declared: declared.status,
    requirements: requirementsOf(subject, vector.version).length,
    legacy: all.status,
  };
});

const pandasDocumented = documentedSupport("pkg:pypi/pandas", "3.1.2", runtime, "3.12");
const pandasDeclared = supports("pkg:pypi/pandas", "3.1.2", runtime, "3.12", { evidence: "declared" });
const fastapiDocumented = documentedSupport("pkg:pypi/fastapi", "0.168.4", runtime, "3.12");
const numpyFuture = documentedSupport("pkg:pypi/numpy", "2.5.5", runtime, "3.15");

console.log(JSON.stringify({
  results,
  pandas: { documented: pandasDocumented.status, declared: pandasDeclared.status },
  fastapiDocumented: fastapiDocumented.status,
  numpyFuture: numpyFuture.status,
  positive: {
    schemaVersion: positive.schemaVersion,
    requirements: rows.map(({ kind }) => kind).sort(),
    sources: [...new Set(rows.map(({ source }) => source.url))].sort(),
  },
}));
`;

describe("packed package reproduces Python compatibility queries offline", () => {
  it("runs supports() and requirementsOf() against the clean packaged candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-python-compatibility-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-python-compatibility-consumer", version: "1.0.0", private: true, type: "module" }),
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
        results: Array<{
          version: string;
          runtimeVersion: string;
          documented: string;
          documentedKind: string | null;
          declared: string;
          requirements: number;
          legacy: string;
        }>;
        pandas: { documented: string; declared: string };
        fastapiDocumented: string;
        numpyFuture: string;
        positive: { schemaVersion: string; requirements: string[]; sources: string[] };
      };
      const cases = JSON.parse(readFileSync("tests/conformance/python-compatibility/cases.json", "utf8")) as {
        cases: Array<{ version: string; runtimeVersion: string; documented: string; declared: string }>;
      };
      assert.deepEqual(
        output.results.map(({ version, runtimeVersion, documented, declared }) => ({
          version,
          runtimeVersion,
          documented,
          declared,
        })),
        cases.cases.map(({ version, runtimeVersion, documented, declared }) => ({
          version,
          runtimeVersion,
          documented,
          declared,
        })),
      );
      assert.deepEqual(
        output.results.map(({ requirements }) => requirements),
        [2, 2, 2, 2, 0],
      );
      assert.equal(output.results[0]?.documented, "not-supported");
      assert.equal(output.results[1]?.documented, "supported");
      assert.equal(output.results[0]?.documentedKind, "documented");
      assert.equal(output.results[1]?.legacy, "supported");
      assert.equal(output.results[2]?.documented, "unknown");
      assert.equal(output.results[3]?.documented, "not-supported");
      assert.equal(output.results[4]?.documented, "unknown");
      assert.deepEqual(output.pandas, { documented: "unknown", declared: "supported" });
      assert.equal(output.fastapiDocumented, "supported");
      assert.equal(output.numpyFuture, "not-supported");
      assert.equal(output.positive.schemaVersion, "ebb.python-compatibility.v1");
      assert.deepEqual(output.positive.requirements, ["declared", "documented"]);
      assert.ok(output.positive.sources.every((url) => url.startsWith("https://")));

      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const commit =
        process.env.GITHUB_SHA ??
        execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      const report = {
        schemaVersion: "ebb.python-compatibility.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          runtimeSupportTable: sha256(readFileSync(resolve(repoRoot, "registry/tables/runtime-support.compat.json"))),
          runtimeSupportDeclaredTable: sha256(
            readFileSync(resolve(repoRoot, "registry/tables/runtime-support-declared.compat.json")),
          ),
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/python-compatibility.json"))),
        },
        cases: [
          { id: "django-5.2.8-python-3.14-inside", category: "positive", result: "pass" },
          { id: "django-5.2.7-python-3.14-outside", category: "negative", result: "pass" },
          { id: "django-undocumented-release", category: "uncertain", result: "pass" },
          { id: "pandas-3.1.2-declared-only", category: "uncertain", result: "pass" },
          { id: "fastapi-0.168.4-python-3.12", category: "positive", result: "pass" },
          { id: "numpy-2.5.5-python-3.15-declared-wide", category: "negative", result: "pass" },
        ],
        result: "pass",
      };
      const reportPath = join(tempRoot, "python-compatibility-report.json");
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
