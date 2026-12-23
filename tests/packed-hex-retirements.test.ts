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

const observe = (id, category, name, version, status) => {
  const result = check("pkg:hex/" + name, version, { context: {} });
  const found = result.supportContext.layers.find((entry) => entry.layer === "upstream");
  assert.equal(found.status, status, id);
  return { id, category, status: found.status, claims: found.claims, sources: found.sources.map(({ url }) => url) };
};

console.log(JSON.stringify([
  observe("retired-plug", "positive", "plug", "1.20.1", "unsupported"),
  observe("live-neighbor", "negative", "plug", "1.20.2", "unknown"),
  observe("retired-hackney", "positive", "hackney", "3.0.0", "unsupported"),
  observe("outside-cohort", "uncertain", "jason", "1.4.4", "unknown"),
]));
`;

describe("packed Hex retirements", () => {
  it("answers check() for retirements from the packed candidate", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-hex-retirements-"));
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
        claims: string[];
        sources: string[];
      }[];
      assert.equal(cases.length, 4);
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const { version } = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(
        `hex-retirements acceptance report: ${JSON.stringify({
          runUrl,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
          version,
          artifactDigests: { tarball: sha256(tarball), registry: sha256("registry/elixir.json") },
          cases,
          result: "pass",
        })}`,
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
