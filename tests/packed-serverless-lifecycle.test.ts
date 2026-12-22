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

const observe = (id, category, purl, version, asOf, context, expected) => {
  const layer = check(purl, version, { asOf, context }).supportContext.layers
    .find((item) => item.layer === "managed-service");
  assert.equal(layer.status, expected, id);
  return { id, category, status: layer.status, sources: layer.sources.map(({ url }) => url) };
};
const node = "pkg:generic/google-cloud-functions-runtime/nodejs22";
const dotnet = "pkg:generic/azure-functions-dotnet";
const gen1 = { provider: "google-cloud-functions", plan: "1st-gen" };
const azure = (stream) => ({ provider: "azure-functions", stream });

assert.equal(check("pkg:generic/dotnet", "8.0.0", { asOf: "2026-12-22" }).status, "unsupported");
console.log(JSON.stringify([
  observe("google-deprecated", "positive", node, "1.0.0", "2027-05-01", gen1, "unsupported"),
  observe("google-decommissioned", "positive", node, "1.0.0", "2027-10-31", gen1, "end-of-life"),
  observe("google-before-deprecation", "negative", node, "1.0.0", "2026-12-22", gen1, "supported"),
  observe("google-no-generation", "uncertain", node, "1.0.0", "2027-10-31",
    { provider: "google-cloud-functions" }, "unknown"),
  observe("azure-in-process", "positive", dotnet, "8.0.0", "2026-12-22", azure("in-process"), "unsupported"),
  observe("azure-isolated-no-date", "uncertain", dotnet, "8.0.0", "2026-12-22", azure("isolated"), "unknown"),
  observe("azure-isolated-listed", "negative", dotnet, "10.0.0", "2026-12-22", azure("isolated"), "supported"),
]));
`;

describe("packed serverless lifecycle", () => {
  it("answers check() by Google generation and Azure worker model from the packed candidate", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-serverless-lifecycle-"));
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
      }[];
      assert.equal(cases.length, 7);
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const { version } = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(
        `serverless-lifecycle acceptance report: ${JSON.stringify({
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
