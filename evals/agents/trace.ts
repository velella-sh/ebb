import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { McpServer, listenStdio } from "../../src/mcp/index.js";
import type { JsonRpcResponse, McpToolResult } from "../../src/mcp/types.js";

export interface ToolCall {
  name: string;
  arguments: unknown;
  structuredContent?: Record<string, unknown>;
  isError: boolean;
}

const secretField = /api[-_ ]?key|authorization|cookie|credential|password|secret|token/iu;

function redact(text: string): string {
  for (const [name, value] of Object.entries(process.env)) {
    if (secretField.test(name) && value && value.length >= 8) text = text.replaceAll(value, "[redacted]");
  }
  return text
    .replace(/\b(?:sk-[\w-]{8,}|gh[pousr]_[\w-]{8,}|github_pat_[\w-]{8,})\b/gu, "[redacted]")
    .replace(/\bBearer\s+[\w.~-]+/giu, "Bearer [redacted]")
    .replace(/(^|[\s"'=])(?:\/(?!\/)|[A-Za-z]:[\/\\])[^\s"'<>]+/gu, "$1[local]");
}

function sanitize(value: unknown): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [redact(name), secretField.test(name) ? "[redacted]" : sanitize(item)]),
    );
  }
  return value;
}

/** Each agent task gets its own trace file. Only tool traffic is recorded; prompts never enter this transport. */
class TracingServer extends McpServer {
  constructor(private readonly tracePath: string) {
    super();
  }

  override async handleMessage(message: unknown): Promise<JsonRpcResponse | null> {
    const response = await super.handleMessage(message);
    if (!response || !message || typeof message !== "object") return response;
    const request = message as { method?: string; params?: { name?: unknown; arguments?: unknown } };
    if (request.method !== "tools/call" || typeof request.params?.name !== "string") return response;
    const result = response.result as McpToolResult | undefined;
    const call: ToolCall = {
      name: request.params.name,
      arguments: request.params.arguments ?? {},
      ...(result?.structuredContent ? { structuredContent: result.structuredContent } : {}),
      isError: Boolean(response.error || result?.isError),
    };
    appendFileSync(this.tracePath, `${JSON.stringify(sanitize(call))}\n`, { mode: 0o600 });
    return response;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url && process.argv[2]) {
  listenStdio(new TracingServer(process.argv[2]));
}
