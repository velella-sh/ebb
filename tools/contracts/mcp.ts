import { McpServer } from "../../src/mcp/server.js";
import type { McpResourceDefinition, McpToolDefinition } from "../../src/mcp/types.js";

export async function rpc(server: McpServer, method: string, params?: unknown): Promise<unknown> {
  const response = await server.handleMessage({ jsonrpc: "2.0", id: 1, method, params });
  if (!response || response.error) throw new Error(`${method}: ${response?.error?.message ?? "no response"}`);
  return response.result;
}

function withoutDescriptions(schema: unknown): unknown {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([key]) => key !== "description")
      .map(([key, value]) => {
        if (["properties", "patternProperties", "$defs", "definitions"].includes(key)) {
          return [
            key,
            Object.fromEntries(Object.entries(value).map(([name, child]) => [name, withoutDescriptions(child)])),
          ];
        }
        if (["items", "additionalProperties", "not", "if", "then", "else"].includes(key)) {
          return [key, withoutDescriptions(value)];
        }
        if (["oneOf", "anyOf", "allOf", "prefixItems"].includes(key)) return [key, value.map(withoutDescriptions)];
        return [key, value];
      }),
  );
}

export async function mcpContract(server = new McpServer()) {
  const { tools } = (await rpc(server, "tools/list")) as { tools: McpToolDefinition[] };
  const { resources } = (await rpc(server, "resources/list")) as { resources: McpResourceDefinition[] };
  return {
    tools: Object.fromEntries(
      tools.map(({ name, inputSchema, outputSchema }) => {
        if (!outputSchema) throw new Error(`Missing output schema for ${name}`);
        return [
          name,
          { inputSchema: withoutDescriptions(inputSchema), outputSchema: withoutDescriptions(outputSchema) },
        ];
      }),
    ),
    resources: Object.fromEntries(
      resources.map(({ uri, name, mimeType }) => {
        const contentSchema = server.getResource(uri)?.contentSchema;
        if (mimeType === "application/json" && !contentSchema) throw new Error(`Missing content schema for ${uri}`);
        return [uri, { name, mimeType, ...(contentSchema && { contentSchema: withoutDescriptions(contentSchema) }) }];
      }),
    ),
  };
}
