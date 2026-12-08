import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "node:test";
import type { RegistryV2 } from "../src/registry.js";
import type { CheckResult } from "../src/check.js";
import { gateVersion, requiredGates } from "../tools/rule-checks/gates.js";
import { packageTarball } from "./package-tarball.js";
import { StdioJsonRpcSession } from "./mcp/stdio-wait.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

function registries(): RegistryV2[] {
  return readdirSync(join(repoRoot, "registry"))
    .filter((name) => name.endsWith(".json") && !name.startsWith("sources.lock") && !name.startsWith("_"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(repoRoot, "registry", name), "utf8")) as RegistryV2)
    .filter((registry) => Array.isArray(registry.rules));
}

describe("archive references and the review trail in the packed package", () => {
  it("returns the registry's archive references and review trail from every entry point", async () => {
    const temp = mkdtempSync(join(tmpdir(), "ebb-packed-trail-"));
    let child: ChildProcessWithoutNullStreams | undefined;
    let session: StdioJsonRpcSession | undefined;
    try {
      const tarball = packageTarball(repoRoot, temp);
      const app = join(temp, "app");
      mkdirSync(app);
      writeFileSync(join(app, "package.json"), '{"name":"ebb-trail-consumer","private":true,"type":"module"}\n');
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const installed = join(app, "node_modules", "@velella", "ebb");
      const api = (await import(pathToFileURL(join(installed, "dist", "src", "index.js")).href)) as {
        check: (purl: string, version: string) => CheckResult;
        sourcesOf: (id: string) => {
          sources: Array<{ url: string; archiveUrl?: string }>;
          reviewDue?: string;
          reviewer: string;
          checks?: RegistryV2["rules"][number]["provenance"]["checks"];
        };
        stale: (options: { asOf: string }) => {
          stale: Array<{
            ruleId: string;
            reviewDue?: string;
            checks?: unknown;
          }>;
        };
      };

      // One rule per registry file: the packed data returns the registry's archive references unchanged.
      for (const registry of registries()) {
        const rule = registry.rules[0]!;
        const trail = api.sourcesOf(rule.id);
        assert.equal(trail.sources.length, rule.sources.length, rule.id);
        for (const [index, source] of rule.sources.entries()) {
          assert.equal(trail.sources[index]!.archiveUrl, source.archiveUrl, `${rule.id} source ${index}`);
        }
      }

      // One rule with a recorded check trail: all four entry points agree with the registry.
      const rule = registries()
        .flatMap((registry) => registry.rules)
        .find((candidate) => candidate.provenance.checks?.length);
      assert.ok(rule, "the registry records at least one check trail");
      const checks = rule.provenance.checks;
      const viaApi = api.sourcesOf(rule.id);
      assert.deepEqual(viaApi.checks, checks);
      const reviewDue = viaApi.reviewDue;
      assert.match(reviewDue ?? "", /^\d{4}-\d{2}-\d{2}$/u);

      const finding = api.stale({ asOf: "2099-01-01" }).stale.find(({ ruleId }) => ruleId === rule.id);
      assert.ok(finding);
      assert.deepEqual(finding.checks, checks);
      assert.equal(finding.reviewDue, reviewDue);

      const bin = join(app, "node_modules", ".bin", "ebb");
      const viaCli = JSON.parse(
        execFileSync(bin, ["sources", rule.id, "--json"], {
          cwd: app,
          encoding: "utf8",
        }),
      ) as {
        checks?: unknown;
        reviewDue?: string;
      };
      assert.deepEqual(viaCli.checks, checks);
      assert.equal(viaCli.reviewDue, reviewDue);

      child = spawn(bin, ["mcp"], {
        cwd: app,
        stdio: ["pipe", "pipe", "pipe"],
      });
      session = new StdioJsonRpcSession(child, { timeoutMs: 10000 });
      session.write({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "trail", version: "1.0.0" },
        },
      });
      await session.waitForResponse(1);
      session.write({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "sources_of", arguments: { ruleId: rule.id } },
      });
      const response = (await session.waitForResponse(2)) as {
        result: { isError: boolean; content: Array<{ text: string }> };
      };
      assert.equal(response.result.isError, false);
      const viaMcp = JSON.parse(response.result.content[0]!.text) as {
        checks?: unknown;
        reviewDue?: string;
      };
      assert.deepEqual(viaMcp.checks, checks);
      assert.equal(viaMcp.reviewDue, reviewDue);
      const packedVerdict = api.check("pkg:golang/github.com/azure/go-autorest/autorest/azure/cli", "v0.4.7");
      const packedMatch = packedVerdict.matches.find(
        ({ ruleId }) => ruleId === "go.module.github.com.azure.go.autorest.autorest.azure.cli.deprecated",
      );
      assert.equal(packedVerdict.status, "deprecated");
      assert.ok(packedMatch?.confidence);
      assert.equal(api.sourcesOf(packedMatch.ruleId).reviewer, gateVersion);
      const samples = [
        ["registry-flag", "go.module.github.com.azure.go.autorest.autorest.azure.cli.deprecated"],
        ["vendor-page", "serverless.aws-lambda.java25"],
      ] as const;
      for (const [index, [kind, id]] of samples.entries()) {
        const rule = registries()
          .flatMap(({ rules }) => rules)
          .find((rule) => rule.id === id);
        assert.ok(rule);
        const apiResult = api.sourcesOf(id);
        assert.equal(apiResult.reviewer, gateVersion);
        const expected = requiredGates(kind, rule);
        const entries = apiResult.checks?.filter(({ tool, result }) => tool === gateVersion && result === "pass");
        assert.deepEqual(
          entries?.map(({ check }) => check),
          expected,
        );
        const cli = JSON.parse(execFileSync(bin, ["sources", id, "--json"], { cwd: app, encoding: "utf8" }));
        assert.equal(cli.reviewer, gateVersion);
        assert.deepEqual(cli.checks, apiResult.checks);
        assert.match(execFileSync(bin, ["sources", id], { cwd: app, encoding: "utf8" }), /Reviewer: ebb-gates@/);
        const requestId = 3 + index;
        session.write({
          jsonrpc: "2.0",
          id: requestId,
          method: "tools/call",
          params: { name: "sources_of", arguments: { ruleId: id } },
        });
        const response = (await session.waitForResponse(requestId)) as {
          result: { isError: boolean; content: { text: string }[] };
        };
        assert.equal(response.result.isError, false);
        const mcp = JSON.parse(response.result.content[0]!.text);
        assert.equal(mcp.reviewer, gateVersion);
        assert.deepEqual(mcp.checks, apiResult.checks);
      }
    } finally {
      await session?.dispose();
      child?.kill();
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
