import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rulesFor, type CheckMatch, type CheckResult } from "../../src/index.js";
import { McpServer } from "../../src/mcp/index.js";
import type { McpToolResult } from "../../src/mcp/types.js";

describe("MCP evidence in every verdict", () => {
  const server = new McpServer();

  it("deprecated package answer carries ruleId, source URL, review date and data version in text and structured output", async () => {
    const resp = await server.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "check",
        arguments: {
          purl: "pkg:npm/request@2.88.2",
        },
      },
    });

    assert.ok(resp && resp.result);
    const toolResult = resp.result as McpToolResult;
    assert.equal(toolResult.isError, false);

    // Text output inspection
    const text = toolResult.content[0]?.text ?? "";
    const parsed = JSON.parse(text);

    assert.equal(parsed.status, "deprecated");
    assert.ok(typeof parsed.dataVersion === "string" && parsed.dataVersion.length > 0);
    assert.ok(parsed.matches.length > 0);

    const match = parsed.matches[0];
    assert.equal(match.ruleId, "npm.package.request.deprecated");
    assert.ok(Array.isArray(match.sources) && match.sources.length > 0);
    assert.ok(match.sources[0].url.startsWith("https://"));
    assert.ok(typeof match.reviewedAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(match.reviewedAt));

    // Structured content inspection
    assert.ok(toolResult.structuredContent);
    const structured = toolResult.structuredContent as typeof parsed;
    assert.equal(structured.status, "deprecated");
    assert.equal(structured.dataVersion, parsed.dataVersion);
    assert.ok(structured.matches.length > 0);

    const structuredMatch = structured.matches[0];
    assert.equal(structuredMatch.ruleId, "npm.package.request.deprecated");
    assert.ok(Array.isArray(structuredMatch.sources) && structuredMatch.sources.length > 0);
    assert.ok(structuredMatch.sources[0].url.startsWith("https://"));
    assert.equal(structuredMatch.sources[0].url, match.sources[0].url);
    assert.equal(structuredMatch.reviewedAt, match.reviewedAt);
  });
});

describe("MCP rule evidence", () => {
  const server = new McpServer();
  async function call(name: string, args: Record<string, unknown>) {
    const response = await server.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    });
    const result = response?.result as McpToolResult;
    assert.equal(result.isError, false, name);
    assert.ok(result.structuredContent);
    return { text: JSON.parse(result.content[0]!.text), output: result.structuredContent };
  }

  it("keeps guidance and absence tied to the matching rule across single, batch, install and replacement queries", async () => {
    const purl = "pkg:npm/request@2.88.2";
    const rule = rulesFor("pkg:npm/request").find((r) => r.id === "npm.package.request.deprecated")!;
    assert.ok(rule.migration && rule.replacements);
    const { text, output } = await call("check", { purl });
    const match = text.matches[0];
    assert.deepEqual(match.migration, rule.migration);
    assert.deepEqual(match.replacements, rule.replacements);
    assert.equal(match.noSuccessor, undefined);
    assert.equal(match.datePrecision, undefined);
    const matches = text.matches.map((m: CheckMatch) => ({ ...m, deadline: m.date }));
    assert.deepEqual(output.matches, matches);
    for (const [name, args] of [
      ["check_all", { items: [purl] }],
      ["check_install", { command: "npm install request@2.88.2" }],
    ] as const) {
      const batch = await call(name, args);
      assert.deepEqual(batch.text.results[0].matches, text.matches);
      assert.deepEqual((batch.output.results as CheckResult[])[0]?.matches, matches);
    }
    const replacement = await call("replacement_for", { purl });
    assert.deepEqual(replacement.output.matches, matches);
    assert.deepEqual(replacement.output.sourceUrls, output.sourceUrls);
    const sources = await call("sources_of", { ruleId: rule.id });
    assert.deepEqual(sources.output.migration, rule.migration);
    assert.deepEqual(sources.text.sources, match.sources);
    const missing = await call("replacement_for", { purl: "pkg:npm/ebb-no-such-component@1.0.0" });
    assert.deepEqual(missing.output.matches, []);
    assert.deepEqual(missing.output.sourceUrls, []);
    assert.equal(missing.output.noSuccessor, undefined);
    assert.equal(missing.output.migration, undefined);
  });

  it("preserves month precision and full citations on deadlines and release lines", async () => {
    const purl = "pkg:github/python/cpython";
    const ruleId = "python.runtime.eol-3.11";
    const rule = rulesFor(purl).find((r) => r.id === ruleId)!;
    const as_of = "2027-10-01";
    const events = await call("upcoming", { purl, as_of, within: "60d" });
    const versions = await call("pick_version", { purl, as_of });
    for (const [response, key] of [
      [events, "events"],
      [versions, "lines"],
    ] as const) {
      assert.deepEqual(response.output[key], response.text[key]);
      const row = response.text[key].find((item: CheckMatch) => item.ruleId === ruleId);
      assert.equal(row.datePrecision, "month");
      assert.deepEqual(row.sources, rule.sources);
      assert.equal(row.deadline ?? row.endDate, "2027-10-31");
    }
    const single = await call("check", { purl, version: "3.11.0" });
    assert.equal(single.text.matches[0].datePrecision, "month");
    assert.equal((await call("sources_of", { ruleId })).output.datePrecision, "month");
    const empty = await call("upcoming", { purl, as_of, within: "1d" });
    assert.deepEqual(empty.output.events, []);
    assert.deepEqual(empty.output.sourceUrls, []);
  });
});
