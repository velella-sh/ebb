import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { cliContract } from "../tools/contracts/cli.js";
import { mcpContract, rpc } from "../tools/contracts/mcp.js";
import { readSnapshot } from "../tools/contracts/snapshots.js";
import { readRegister } from "../tools/schema-evolution/register.js";
import { runAction } from "../action/main.js";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");
const guide = "https://velella.sh/ebb/ci-surface-migration/";
const sbom = resolve(repoRoot, "examples/pre-commit/sbom-fail.json");

describe("packed package surfaces the CI deprecation notices", () => {
  it("prints the migration notice from the installed tarball and keeps behavior", async () => {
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

      const packed = (path: string) => pathToFileURL(join(app, "node_modules/@velella/ebb/dist/src", path)).href;
      const dispatch = await import(packed("cli/contract.js"));
      const context = await import(packed("cli/context.js"));
      const cli = cliContract(context.commandOptions, dispatch, context.outputDefaults);
      assert.deepEqual(cli, readSnapshot("cli"));
      const { McpServer } = await import(packed("mcp/index.js"));
      const server = new McpServer();
      assert.deepEqual(await mcpContract(server), readSnapshot("mcp"));
      const result = (await rpc(server, "tools/call", {
        name: "check",
        arguments: { purl: "pkg:npm/request@2.88.2" },
      })) as { structuredContent: { status: string } };
      assert.equal(result.structuredContent.status, "deprecated");

      const entries = readRegister(repoRoot).contracts ?? [];
      for (const [alias, replacement, ...args] of [
        ["replace", "replacement", "pkg:npm/request@2.88.2"],
        ["sources-of", "sources", "npm.package.request.deprecated"],
        ["status", "data-status"],
        ["freshness", "data-status"],
      ] as const) {
        const flags = [...args, "--json", "--as-of", "2026-12-01", "--offline"];
        const canonical = run([replacement, ...flags]);
        const legacy = run([alias, ...flags]);
        assert.ok(canonical.status === 0 || canonical.status === 1, canonical.stderr);
        assert.doesNotThrow(() => JSON.parse(canonical.stdout));
        assert.equal(legacy.stdout, canonical.stdout);
        assert.equal(legacy.status, canonical.status);
        assert.ok(!canonical.stderr.includes("deprecated"));
        const entry = entries.find((e) => e.file === "api/cli.contract.json" && e.pointer === "/commands/" + alias);
        assert.ok(entry);
        assert.equal(entry.replacement, "ebb " + replacement);
        assert.deepEqual(dispatch.findCommand(alias).deprecated, {
          replacement,
          announcedIn: entry.announcedIn,
          removeIn: entry.removeIn,
        });
        assert.ok(legacy.stderr.includes("ebb " + alias + " is deprecated"));
        assert.ok(legacy.stderr.includes(entry.replacement));
        assert.ok(legacy.stderr.includes(entry.removeIn));
      }

      const invalid = run(["replace", "--json"]);
      assert.equal(invalid.status, 2);
      assert.equal(JSON.parse(invalid.stderr).code, "invalid-purl");

      // Pre-commit hook: same invocation as .pre-commit-hooks.yaml, with pre-commit's environment.
      const plain = run(["check-all", sbom, "--fail-on", "end-of-life"]);
      const hook = run(["check-all", sbom, "--fail-on", "end-of-life"], { PRE_COMMIT: "1" });
      assert.equal(plain.stderr, "");
      assert.match(hook.stderr, /Run ebb check-all from your own hook/);
      assert.ok(hook.stderr.includes(`${guide}#pre-commit-hooks`));
      assert.equal(hook.status, plain.status);
      assert.equal(hook.stdout, plain.stdout);

      // xeol-compatible output path.
      const xeol = run(["check-all", sbom, "--format", "xeol-json"]);
      assert.match(xeol.stderr, /Use ebb check-all --format json/);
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
      assert.match(stdout, /Apply your own gate to CLI or MCP verdicts/);
      assert.ok(stdout.includes(`${guide}#github-action-fail-on`));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
