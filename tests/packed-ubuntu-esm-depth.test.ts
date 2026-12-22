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

const observe = (id, category, name, version, context, layer, status) => {
  const result = check("pkg:deb/ubuntu/" + name, version, {
    context: { distribution: "ubuntu", provider: "ubuntu-pro", ...context },
    asOf: "2026-12-22",
  });
  const found = result.supportContext.layers.find((entry) => entry.layer === layer);
  assert.equal(found.status, status, id);
  return { id, category, status: found.status, claims: found.claims, sources: found.sources.map(({ url }) => url) };
};

const jammy = { release: "22.04" };
console.log(JSON.stringify([
  observe("main-standard", "positive", "pcre3", "2:8.39-13ubuntu0.22.04.1", jammy, "distribution", "supported"),
  observe("universe-standard", "negative", "redis", "5:6.0.16-1ubuntu1.2", jammy, "distribution", "unsupported"),
  observe("unknown-plan", "uncertain", "redis", "5:6.0.16-1ubuntu1.2", jammy, "managed-service", "unknown"),
  observe(
    "universe-esm-apps",
    "positive",
    "redis",
    "5:6.0.16-1ubuntu1.2",
    { ...jammy, plan: "esm-apps", entitlement: "active" },
    "managed-service",
    "supported",
  ),
]));
`;

describe("packed Ubuntu ESM depth", () => {
  it("answers check() by component and plan from the packed candidate", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-ubuntu-esm-depth-"));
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
        `ubuntu-esm-depth acceptance report: ${JSON.stringify({
          runUrl,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
          version,
          artifactDigests: { tarball: sha256(tarball), registry: sha256("registry/distro.json") },
          cases,
          result: "pass",
        })}`,
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
