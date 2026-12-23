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
import { requirementsOf, supports } from "@velella/ebb/compat";

const torch = { subject: "pkg:pypi/torch", version: "2.5.1", os: "linux", build: "cu121" };
const status = (extra) => supports({ ...torch, ...extra }).status;

console.log(JSON.stringify({
  minimum: status({ driver: "525" }),
  below: status({ driver: "524.99" }),
  cpu: status({ build: "cpu" }),
  missing: status({ build: "cu999", driver: "600" }),
  requirements: requirementsOf(torch.subject, torch.version).length,
}));
`;

describe("packed package evaluates GPU compatibility offline", () => {
  it("runs supports() and requirementsOf() against the clean candidate and records evidence", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-gpu-compatibility-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({
          name: "ebb-gpu-compatibility-consumer",
          version: "1.0.0",
          private: true,
          type: "module",
        }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const manifest = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output: unknown = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" }),
      );
      assert.deepEqual(output, {
        minimum: "supported",
        below: "not-supported",
        cpu: "not-required",
        missing: "unknown",
        requirements: 3,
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
        schemaVersion: "ebb.gpu-compatibility.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          table: sha256(readFileSync(resolve(repoRoot, "registry/tables/gpu-compatibility.compat.json"))),
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/gpu-compatibility.json"))),
          schema: sha256(readFileSync(resolve(repoRoot, "schemas/gpu-compatibility.v1.schema.json"))),
        },
        cases: [
          { id: "torch-2.5.1-cu121-driver-minimum", category: "positive", result: "pass" },
          { id: "torch-2.5.1-cu121-driver-below", category: "negative", result: "pass" },
          { id: "torch-2.5.1-cpu", category: "positive", result: "pass" },
          { id: "torch-2.5.1-unlisted-build", category: "uncertain", result: "pass" },
        ],
        result: "pass",
      };
      const reportPath = join(tempRoot, "gpu-compatibility-report.json");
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
