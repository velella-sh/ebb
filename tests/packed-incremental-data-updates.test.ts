import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { gunzipSync } from "node:zlib";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");
const nodeCmd = process.execPath;

const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

describe("packed incremental data updates on a clean installed candidate", () => {
  it("reconstructs and verifies the signed snapshot offline with positive, negative and uncertain cases", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-incremental-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-incremental-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const manifest = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
        bin: { ebb: string };
      };
      const bin = join(app, "node_modules/@velella/ebb", manifest.bin.ebb);

      const bind = (name: string) => `tests/fixtures/published-bundles/${name}`;
      const baseBytes = gunzipSync(readFileSync(resolve(bind("ebb-data-2026.12.03.json.gz"))));
      const targetBytes = gunzipSync(readFileSync(resolve(bind("ebb-data-2026.12.04.json.gz"))));
      const baseSignature = readFileSync(resolve(bind("ebb-data-2026.12.03.json.sigstore.json")));
      const targetSignature = readFileSync(resolve(bind("ebb-data-2026.12.04.json.sigstore.json")));
      const baseVersion = "2026.12.03";
      const targetVersion = "2026.12.04";
      const targetSigName = `ebb-data-${targetVersion}.json.sigstore.json`;

      const offlineDir = join(tempRoot, "offline");
      mkdirSync(offlineDir, { recursive: true });
      const basePath = join(offlineDir, `ebb-data-${baseVersion}.json`);
      const targetPath = join(offlineDir, `ebb-data-${targetVersion}.json`);
      const targetSigPath = join(offlineDir, targetSigName);
      const baseSigPath = join(offlineDir, `ebb-data-${baseVersion}.json.sigstore.json`);
      const deltaPath = join(offlineDir, `ebb-data-${targetVersion}.delta.json`);
      writeFileSync(basePath, baseBytes);
      writeFileSync(targetPath, targetBytes);
      writeFileSync(targetSigPath, targetSignature);
      writeFileSync(baseSigPath, baseSignature);
      execFileSync(
        nodeCmd,
        [
          resolve("dist/tools/release/build-data-delta.js"),
          "--base",
          basePath,
          "--target",
          targetPath,
          "--out",
          deltaPath,
        ],
        { cwd: repoRoot, stdio: "pipe" },
      );
      assert.ok(existsSync(deltaPath), "published snapshot pair must produce an economic delta");
      const deltaBytes = readFileSync(deltaPath);

      const run = (cache: string, args: string[]) => {
        const result = spawnSync(nodeCmd, [bin, ...args], {
          cwd: app,
          encoding: "utf8",
          env: { ...process.env, EBB_DATA_DIR: cache, EBB_OFFLINE: "1" },
        });
        return { status: result.status, stdout: result.stdout, stderr: result.stderr };
      };

      // Positive: explicit offline delta stages the verified target and both verify entry points accept it.
      const cache = join(tempRoot, "cache");
      const positiveUpdate = run(cache, [
        "update",
        "--offline",
        "--delta",
        deltaPath,
        "--base",
        basePath,
        "--signature",
        targetSigPath,
        "--data-version",
        targetVersion,
      ]);
      assert.equal(positiveUpdate.status, 0, positiveUpdate.stderr);
      assert.match(positiveUpdate.stdout, /Downloaded data version 2026\.12\.04 to cache \(pinned\)/u);
      const stagedBundle = join(cache, "data", targetVersion, "bundle.json");
      assert.deepEqual(readFileSync(stagedBundle), targetBytes);
      const positiveVerify = run(cache, ["verify", stagedBundle, "--json"]);
      assert.equal(positiveVerify.status, 0, positiveVerify.stderr);
      assert.equal((JSON.parse(positiveVerify.stdout) as { version: string }).version, targetVersion);
      const deltaVerify = run(cache, ["verify", deltaPath, "--base", basePath, "--json"]);
      assert.equal(deltaVerify.status, 0, deltaVerify.stderr);
      const deltaJson = JSON.parse(deltaVerify.stdout) as { ok: boolean; type: string; version: string };
      assert.equal(deltaJson.ok, true);
      assert.equal(deltaJson.type, "delta");
      assert.equal(deltaJson.version, targetVersion);

      // Negative: a corrupt delta is refused and leaves the candidate cache without a target snapshot.
      const corruptDeltaPath = join(offlineDir, "corrupt.delta.json");
      const corrupt = JSON.parse(deltaBytes.toString("utf8")) as {
        operations: Array<{ op: string; data?: string }>;
      };
      const insert = corrupt.operations.find((operation) => operation.op === "insert");
      assert.ok(insert?.data);
      insert.data = Buffer.from("tampered").toString("base64") + insert.data.slice(12);
      writeFileSync(corruptDeltaPath, JSON.stringify(corrupt));
      const cache2 = join(tempRoot, "cache-corrupt");
      const negative = run(cache2, [
        "update",
        "--offline",
        "--delta",
        corruptDeltaPath,
        "--base",
        basePath,
        "--signature",
        targetSigPath,
        "--data-version",
        targetVersion,
      ]);
      assert.notEqual(negative.status, 0);
      assert.equal(existsSync(join(cache2, "data", targetVersion, "bundle.json")), false);

      // Uncertain: a mismatched signature reference is refused by verify.
      const wrongSignature = join(offlineDir, "wrong.sigstore.json");
      writeFileSync(wrongSignature, "{}");
      const uncertain = run(cache, ["verify", deltaPath, "--base", basePath, "--signature", wrongSignature, "--json"]);
      assert.notEqual(uncertain.status, 0);

      // Prior contract: the full signed bundle still stages and verifies unchanged.
      const cache3 = join(tempRoot, "cache-full");
      const full = run(cache3, [
        "update",
        "--offline",
        "--from",
        targetPath,
        "--signature",
        targetSigPath,
        "--data-version",
        targetVersion,
      ]);
      assert.equal(full.status, 0, full.stderr);
      const fullVerify = run(cache3, ["verify", join(cache3, "data", targetVersion, "bundle.json"), "--json"]);
      assert.equal(fullVerify.status, 0, fullVerify.stderr);

      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const commit =
        process.env.GITHUB_SHA ??
        execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      const report = {
        schemaVersion: "ebb.incremental-data-updates.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: targetVersion,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          baseBundle: sha256(baseBytes),
          targetBundle: sha256(targetBytes),
          delta: sha256(deltaBytes),
          targetSignature: sha256(targetSignature),
        },
        cases: [
          { id: "delta-update-verify", category: "positive", result: "pass" },
          { id: "corrupt-delta-refused", category: "negative", result: "pass" },
          { id: "signature-reference-mismatch", category: "uncertain", result: "pass" },
          { id: "full-bundle-fallback", category: "uncertain", result: "pass" },
        ],
        result: "pass",
      };
      const reportPath = join(tempRoot, "packed-incremental-data-updates-report.json");
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
      assert.equal(JSON.parse(readFileSync(reportPath, "utf8")).result, "pass");
      assert.match(report.artifactDigests.delta, /^[a-f0-9]{64}$/u);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
