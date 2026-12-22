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

const observe = (id, category, provider, version, context, status) => {
  const result = check("pkg:generic/" + provider, version, { context, asOf: "2026-12-23" });
  const found = result.supportContext.layers.find((entry) => entry.layer === "managed-service");
  assert.equal(found.status, status, id);
  return { id, category, status: found.status, claims: found.claims, sources: found.sources.map(({ url }) => url) };
};

console.log(JSON.stringify([
  observe("gke-rapid-channel", "positive", "google-gke", "1.37.0", { stream: "rapid" }, "supported"),
  observe("gke-no-channel", "uncertain", "google-gke", "1.37.0", {}, "supported"),
  observe("eks-extended-plan", "positive", "amazon-eks", "1.33.0", { plan: "extended" }, "supported"),
  observe("eks-default", "negative", "amazon-eks", "1.33.0", {}, "unknown"),
  observe("aks-lts-plan", "positive", "azure-aks", "1.34.0", { plan: "lts" }, "supported"),
  observe("aks-default", "negative", "azure-aks", "1.34.0", {}, "unknown"),
  observe("aks-undated-minor", "uncertain", "azure-aks", "1.38.0", {}, "unknown"),
]));
`;

describe("packed managed Kubernetes depth", () => {
  it("answers check() by channel and plan from the packed candidate", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-managed-kubernetes-depth-"));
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
      assert.equal(cases.length, 7);
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const { version } = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(
        `managed-kubernetes-depth acceptance report: ${JSON.stringify({
          runUrl,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
          version,
          artifactDigests: { tarball: sha256(tarball), registry: sha256("registry/kubernetes.json") },
          cases,
          result: "pass",
        })}`,
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
