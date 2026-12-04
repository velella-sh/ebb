import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { packageTarball } from "../package-tarball.js";

const failures = [
  ["invalid-purl", 2, ["check", "pkg:1npm/request", "2.88.2"]],
  ["invalid-version", 2, ["check", "pkg:pypi/django", "bad-version"]],
  ["invalid-date", 2, ["as-of", "2026-02-29", "pkg:npm/request", "2.88.2"]],
  ["package-file-not-found", 2, ["check-all", "missing-input.json"]],
  ["offline", 1, ["update", "--offline"]],
  ["internal", 2, ["unknown-command"]],
] as const;

it("prints the three diagnostic parts for seven failures from the installed offline tarball", () => {
  const cwd = mkdtempSync(join(tmpdir(), "ebb-error-tarball-"));
  try {
    const tarball = packageTarball(process.cwd(), cwd);
    writeFileSync(join(cwd, "package.json"), '{"private":true}\n');
    execFileSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
      { cwd, stdio: "pipe" },
    );
    const cli = join(cwd, "node_modules", "@velella", "ebb", "dist", "src", "bin.js");
    const run = (args: readonly string[], input?: string) =>
      spawnSync(process.execPath, [cli, "--quiet", ...args], {
        cwd,
        encoding: "utf8",
        input,
        timeout: 15_000,
        env: { ...process.env, EBB_DATA_DIR: join(cwd, "data"), EBB_OFFLINE: "1" },
      });
    for (const [code, exit, args] of failures) {
      const result = run(args);
      assert.ifError(result.error);
      assert.equal(result.status, exit, result.stderr);
      const lines = result.stderr.trim().split("\n");
      assert.equal(lines.length, 3, result.stderr);
      assert.match(lines[0]!, /^Error: .+/);
      assert.match(lines[1]!, /^Fix: .+/);
      assert.equal(lines[2], `Docs: https://velella.sh/ebb/errors/#${code}`);
    }

    const request = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "check", arguments: { purl: "pkg:1npm/request", version: "2.88.2" } },
    };
    const mcp = run(["mcp"], `${JSON.stringify(request)}\n`);
    assert.ifError(mcp.error);
    assert.equal(mcp.status, 0, mcp.stderr);
    const result = JSON.parse(mcp.stdout).result;
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent.code, "invalid-purl");
    assert.equal(result.structuredContent.docs, "https://velella.sh/ebb/errors/#invalid-purl");
    assert.deepEqual(result.content[0].text.split("\n"), [
      `Error: ${result.structuredContent.message}`,
      `Fix: ${result.structuredContent.fix}`,
      `Docs: ${result.structuredContent.docs}`,
    ]);
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
