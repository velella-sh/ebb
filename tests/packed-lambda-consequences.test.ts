import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { check } from "@velella/ebb";

const observe = (id, category, runtime, asOf, expected) => {
  const [match] = check("pkg:generic/aws-lambda-runtime/" + runtime, "1.0.0", { asOf }).matches;
  const operations = Object.fromEntries(match.consequences.operations.map((item) => [item.operation, item.status]));
  assert.deepEqual(operations, expected, id);
  const sources = match.consequences.milestones.map(({ source }) => source.url + "#" + source.pointer);
  return { id, category, operations, sources };
};

console.log(JSON.stringify([
  observe("deprecated-create-allowed", "positive", "python3.10", "2026-12-22",
    { use: "deprecated", create: "available", update: "available" }),
  observe("create-blocked-update-allowed", "negative", "python3.10", "2027-07-29",
    { use: "deprecated", create: "blocked", update: "available" }),
  observe("no-block-documented", "uncertain", "dotnet9", "2026-12-22", { use: "deprecated" }),
]));
`;

describe("packed Lambda consequences", () => {
  it("answers check() with separate Lambda operation blocks from the packed candidate", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-lambda-consequences-"));
    try {
      const tarball = packageTarball(resolve("."), tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(join(app, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }));
      execFileSync(npmCmd, ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const cases = JSON.parse(execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" })) as {
        id: string;
        sources: string[];
      }[];
      assert.equal(cases.length, 3);
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const { version } = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(
        `lambda-consequences acceptance report: ${JSON.stringify({
          runUrl,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
          version,
          artifactDigests: { tarball: sha256(tarball), registry: sha256("registry/serverless.json") },
          cases,
          result: "pass",
        })}`,
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
