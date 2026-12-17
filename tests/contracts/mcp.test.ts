import assert from "node:assert/strict";
import { test } from "node:test";
import { mcpContract } from "../../tools/contracts/mcp.js";
import { readSnapshot } from "../../tools/contracts/snapshots.js";

test("MCP registrations match the committed contract", async () => {
  const contract = await mcpContract();
  assert.equal(Object.keys(contract.tools).length, 10);
  assert.deepEqual(contract, readSnapshot("mcp"), "Run npm run contracts to regenerate snapshots");
});
