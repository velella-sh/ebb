import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { McpServer } from "../../src/mcp/index.js";
import type { McpToolResult } from "../../src/mcp/types.js";

describe("MCP pick_version tool", () => {
  const server = new McpServer();

  async function call(args: Record<string, unknown>): Promise<McpToolResult> {
    const resp = await server.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "pick_version", arguments: args },
    });
    assert.ok(resp);
    return resp.result as McpToolResult;
  }

  it("describes itself as the tool to call before choosing a runtime or major version", async () => {
    const resp = await server.handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    assert.ok(resp);
    const tools = (resp.result as { tools: Array<{ name: string; description: string }> }).tools;
    const tool = tools.find((entry) => entry.name === "pick_version");
    assert.ok(tool);
    assert.match(tool.description, /before choosing a runtime or a major version/i);
  });

  it("returns lines and a recommendation for a runtime", async () => {
    const result = await call({ purl: "node", as_of: "2026-11-15" });
    assert.equal(result.isError, false);
    const parsed = JSON.parse(result.content[0]?.text ?? "{}") as {
      summary: string;
      complete: boolean;
      recommendation: { lineId: string };
      lines: Array<{ id: string }>;
    };
    assert.match(parsed.summary, /26\.x/);
    assert.equal(parsed.recommendation.lineId, "26.x");
    assert.equal(parsed.complete, false);
    assert.ok(parsed.lines.some((line) => line.id === "22.x"));
    const structured = result.structuredContent as { recommendation: { lineId: string }; summary?: string };
    assert.equal(structured.recommendation.lineId, "26.x");
    assert.equal(structured.summary, undefined);
  });

  it("returns no recommendation for a package whose line has ended", async () => {
    const result = await call({ purl: "pkg:npm/request", as_of: "2026-11-15" });
    assert.equal(result.isError, false);
    const parsed = JSON.parse(result.content[0]?.text ?? "{}") as {
      recommendation: null;
      lines: Array<{ id: string }>;
    };
    assert.equal(parsed.recommendation, null);
    assert.equal(parsed.lines[0]?.id, "*");
    const structured = result.structuredContent as { recommendation: null; lines: Array<{ id: string }> };
    assert.equal(structured.recommendation, null);
    assert.equal(structured.lines[0]?.id, "*");
  });

  it("rejects an invalid reference date instead of using the current day", async () => {
    for (const as_of of [20261115, null, "2026-02-30"]) {
      const result = await call({ purl: "node", as_of });
      assert.equal(result.isError, true);
      assert.match(result.content[0]?.text ?? "", /date/);
      assert.equal(result.structuredContent?.code, "invalid-date");
      assert.equal(result.structuredContent?.docs, "https://velella.sh/ebb/errors/#invalid-date");
    }
  });

  it("returns an empty answer for an unknown component", async () => {
    const result = await call({ purl: "pkg:npm/not-a-real-ebb-package", as_of: "2026-11-15" });
    assert.equal(result.isError, false);
    const parsed = JSON.parse(result.content[0]?.text ?? "{}") as { lines: unknown[]; complete: boolean };
    assert.deepEqual(parsed.lines, []);
    assert.equal(parsed.complete, false);
    const structured = result.structuredContent as { lines: unknown[]; complete: boolean; purl: string };
    assert.deepEqual(structured.lines, []);
    assert.equal(structured.complete, false);
    assert.equal(structured.purl, "pkg:npm/not-a-real-ebb-package");
  });
});
