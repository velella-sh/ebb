import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { ToolTask } from "../../evals/agents/score.js";
import { McpServer } from "../../src/mcp/index.js";
import type { McpToolDefinition, McpToolResult } from "../../src/mcp/types.js";

const tasks = JSON.parse(readFileSync("evals/agents/tools.json", "utf8")) as ToolTask[];
const server = new McpServer();
const definitions = await server.handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
const tools = (definitions?.result as { tools: McpToolDefinition[] }).tools;
const ajv = new Ajv2020({ strict: false, validateFormats: false });

test("all eleven MCP tools use the same structured result context", async () => {
  assert.equal(tools.length, 11);
  for (const { name, outputSchema } of tools) {
    const task = tasks.find(({ expectTool }) => expectTool === name);
    assert.ok(task);
    assert.ok(outputSchema);
    const validate = ajv.compile(outputSchema);
    const args = task.toolInput;
    const response = await server.handleMessage({
      jsonrpc: "2.0",
      id: task.id,
      method: "tools/call",
      params: { name, arguments: args },
    });
    const result = response?.result as McpToolResult;
    const output = result.structuredContent;
    assert.ok(output && !result.isError, name);
    assert.equal(validate(output), true, `${name}: ${ajv.errorsText(validate.errors)}`);
    for (const key of ["version", "status", "deadline"] as const) {
      if (output[key] != null) assert.equal(typeof output[key], "string", `${name}.${key}`);
    }
    if (output.purl != null) assert.equal(typeof output.purl, "string", `${name}.purl`);
    if (output.sourceUrls !== undefined) {
      assert.ok(Array.isArray(output.sourceUrls) && output.sourceUrls.every((url) => typeof url === "string"), name);
    }
    assert.equal(output.asOf, args.as_of ?? new Date().toISOString().slice(0, 10), name);
    assert.equal(typeof output.dataVersion, "string", name);
  }
});
