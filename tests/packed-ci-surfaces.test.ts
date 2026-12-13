import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { runAction } from "../action/main.js";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");
const guide = "https://velella.sh/ebb/ci-surface-migration/";
const sbom = resolve(repoRoot, "examples/pre-commit/sbom-fail.json");

describe("packed package surfaces the CI deprecation notices", () => {
  it("prints the migration notice from the installed tarball and keeps behavior", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-ci-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(join(app, "package.json"), JSON.stringify({ name: "ebb-ci-consumer", private: true }));
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const ebb = join(app, "node_modules", ".bin", process.platform === "win32" ? "ebb.cmd" : "ebb");
      const run = (args: string[], env: Record<string, string> = {}) => {
        const base = { ...process.env };
        delete base.PRE_COMMIT;
        return spawnSync(ebb, args, { cwd: app, encoding: "utf8", env: { ...base, ...env } });
      };

      // Pre-commit hook: same invocation as .pre-commit-hooks.yaml, with pre-commit's environment.
      const plain = run(["check-all", sbom, "--fail-on", "end-of-life"]);
      const hook = run(["check-all", sbom, "--fail-on", "end-of-life"], { PRE_COMMIT: "1" });
      assert.equal(plain.stderr, "");
      assert.ok(hook.stderr.includes(`${guide}#pre-commit-hooks`));
      assert.equal(hook.status, plain.status);
      assert.equal(hook.stdout, plain.stdout);

      // xeol-compatible output path.
      const xeol = run(["check-all", sbom, "--format", "xeol-json"]);
      assert.ok(xeol.stderr.includes(`${guide}#xeol-replacement-workflow`));
      const payload = JSON.parse(xeol.stdout) as Record<string, unknown>;
      assert.ok("matches" in payload || "descriptor" in payload || Object.keys(payload).length > 0);

      // Candidate Action from this checkout.
      let stdout = "";
      const code = runAction({ INPUT_PURLS: "pkg:npm/request@2.88.2", INPUT_FAIL_ON: "deprecated" }, {
        stdout: { write: (chunk: string) => ((stdout += chunk), true) },
        stderr: { write: () => true },
      } as never);
      assert.equal(code, 1);
      assert.ok(stdout.includes(`${guide}#github-action-fail-on`));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
