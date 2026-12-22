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
import { upgradePaths } from "@velella/ebb";

globalThis.fetch = () => { throw new Error("upgrade paths attempted network access"); };

const directory = join(process.argv[2], "tests/conformance/upgrade-paths");
const read = (name) => JSON.parse(readFileSync(join(directory, name), "utf8"));
const { input } = read("cases.json");
const positive = upgradePaths(input);
assert.deepEqual(positive, read("positive.json"));

// Bundled signed-snapshot data: the direct edge is rejected and the missing Django support is reported.
const { tables, ...rest } = input;
const bundled = upgradePaths({
  ...rest,
  components: input.components.map(({ purl, versions }) => ({ purl, versions })),
});

console.log(JSON.stringify({
  status: positive.status,
  changes: positive.paths[0].steps.flatMap((step) => step.changes.map((c) => c.to)),
  direct: positive.blockers[0].reason,
  bundledStatus: bundled.status,
  bundledReasons: [...new Set(bundled.blockers.map((blocker) => blocker.reason))],
}));
`;

describe("packed package reproduces upgrade-path scenarios offline", () => {
  it("runs upgradePaths() against the clean packed candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-upgrade-paths-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-upgrade-paths-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs", repoRoot], { cwd: app, encoding: "utf8" }),
      ) as Record<string, unknown>;
      assert.deepEqual(output, {
        status: "found",
        changes: ["5.2.8", "3.14"],
        direct: "incompatible",
        bundledStatus: "insufficient-evidence",
        bundledReasons: ["incompatible", "unknown-support"],
      });

      const manifest = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const report = {
        schemaVersion: "ebb.upgrade-paths.report.v1",
        runUrl: process.env.GITHUB_RUN_ID ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
        commit:
          process.env.GITHUB_SHA ??
          execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          cases: sha256(readFileSync(resolve(repoRoot, "tests/conformance/upgrade-paths/cases.json"))),
        },
        result: "pass",
      };
      assert.match(report.commit, /^[a-f0-9]{40}$/u);
      console.log(JSON.stringify(report));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
