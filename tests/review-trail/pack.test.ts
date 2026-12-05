import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { packageTarball } from "../package-tarball.js";

test("the installed library, CLI and MCP expose the same evidence trail", () => {
  const cwd = mkdtempSync(join(tmpdir(), "ebb-review-trail-"));
  try {
    const tarball = packageTarball(process.cwd(), cwd);
    writeFileSync(join(cwd, "package.json"), '{"private":true}\n');
    execFileSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
      { cwd, stdio: "pipe" },
    );
    const options = {
      cwd,
      encoding: "utf8",
      env: { ...process.env, EBB_DATA_DIR: join(cwd, "data"), EBB_OFFLINE: "1" },
    } as const;
    const bin = join(cwd, "node_modules", "@velella", "ebb", "dist", "src", "bin.js");
    const id = "npm.package.request.deprecated";
    const script = `
      import assert from "node:assert/strict";
      import { sourcesOf, stale } from "@velella/ebb";
      const registry = (await import("@velella/ebb/registry/npm.json", { with: { type: "json" } })).default;
      const rule = registry.rules.find(({ id }) => id === ${JSON.stringify(id)});
      const source = sourcesOf(rule.id);
      const finding = stale({ asOf: "2029-01-01" }).stale.find(({ ruleId }) => ruleId === rule.id);
      const due = new Date(rule.provenance.reviewedAt);
      due.setUTCDate(due.getUTCDate() + (registry.freshness?.maxReviewAgeDays ?? 365));
      assert.ok(rule.provenance.checks.length > 0);
      assert.deepEqual(source.checks, rule.provenance.checks);
      assert.equal(source.reviewDue, due.toISOString().slice(0, 10));
      assert.deepEqual(finding.checks, source.checks);
      assert.equal(finding.reviewDue, source.reviewDue);
      const singleSource = sourcesOf("npm.package.left-pad.deprecated");
      const leftPad = registry.rules.find(({ id }) => id === singleSource.ruleId);
      assert.equal(leftPad.singleSource.reason, "sole-publisher");
      assert.deepEqual(singleSource.singleSource, leftPad.singleSource);
      const twoSources = sourcesOf("serverless.google-appengine-runtime.nodejs16");
      assert.equal(twoSources.sources.length, 2);
      assert.equal(twoSources.sources[1].url, "https://docs.cloud.google.com/appengine/docs/standard/nodejs/release-notes");
      assert.equal(twoSources.sources[1].archivedAt, "2026-05-15");
      assert.equal(Object.hasOwn(twoSources, "singleSource"), false);
      console.log(JSON.stringify({ checks: source.checks, reviewDue: source.reviewDue, singleSource, twoSources }));
    `;
    const expected = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], options));
    const cli = (args: string[], input?: string) =>
      execFileSync(process.execPath, [bin, "--quiet", ...args], { ...options, ...(input ? { input } : {}) });
    const data = JSON.parse(cli(["sources", id, "--json"]));
    assert.deepEqual(data.checks, expected.checks);
    assert.equal(data.reviewDue, expected.reviewDue);
    const text = cli(["sources", id]);
    assert.ok(text.includes(`Review due: ${expected.reviewDue}`));
    assert.ok(text.includes("Review checks:"));
    for (const { check, result, at, tool } of expected.checks) {
      assert.ok(text.includes(`${check}: ${result} (${at}, ${tool})`));
    }

    const request = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "sources_of", arguments: { ruleId: id } },
    };
    const mcp = JSON.parse(cli(["mcp"], `${JSON.stringify(request)}\n`)).result.structuredContent;
    assert.deepEqual(mcp.checks, expected.checks);
    assert.equal(mcp.reviewDue, expected.reviewDue);

    for (const result of [expected.singleSource, expected.twoSources]) {
      assert.deepEqual(JSON.parse(cli(["sources", result.ruleId, "--json"])), result);
      const call = { ...request, params: { ...request.params, arguments: { ruleId: result.ruleId } } };
      const reply = JSON.parse(cli(["mcp"], `${JSON.stringify(call)}\n`)).result.structuredContent;
      assert.deepEqual(reply.sources, result.sources);
      assert.equal(Object.hasOwn(reply, "singleSource"), Object.hasOwn(result, "singleSource"));
      assert.deepEqual(reply.singleSource, result.singleSource);
    }
    const single = expected.singleSource.singleSource;
    assert.ok(cli(["sources", expected.singleSource.ruleId]).includes(single.note));
    assert.ok(cli(["sources", expected.singleSource.ruleId, "--format", "markdown"]).includes(single.reason));
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
});
