import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { McpServer, listenStdio } from "../../src/mcp/index.js";
import type { JsonRpcResponse, McpToolResult } from "../../src/mcp/types.js";

export interface ToolCall {
  name: string;
  arguments: unknown;
  structuredContent?: Record<string, unknown>;
  isError: boolean;
  result?: unknown;
}

const secretField = /api[-_ ]?key|authorization|cookie|credential|password|secret|token/iu;

export function redactTraceText(text: string): string {
  for (const [name, value] of Object.entries(process.env)) {
    if (secretField.test(name) && value && value.length >= 8) text = text.replaceAll(value, "[redacted]");
  }
  return text
    .replace(/\b(?:sk-[\w-]{8,}|gh[pousr]_[\w-]{8,}|github_pat_[\w-]{8,})\b/gu, "[redacted]")
    .replace(/\bBearer\s+[\w.~-]+/giu, "Bearer [redacted]")
    .replace(/(^|[\s"'=])(?:\/(?!\/)|[A-Za-z]:[\/\\])[^\s"'<>]+/gu, "$1[local]");
}

function sanitize(value: unknown): unknown {
  if (typeof value === "string") return redactTraceText(value);
  if (Array.isArray(value)) return value.map(sanitize);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => [redactTraceText(name), secretField.test(name) ? "[redacted]" : sanitize(item)]),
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
      result: response.error ?? result,
    };
    appendFileSync(this.tracePath, `${JSON.stringify(sanitize(call))}\n`, { mode: 0o600 });
    return response;
  }
}

export function traceCommand(tracePath: string): { command: string; args: string[] } {
  return { command: process.execPath, args: [fileURLToPath(import.meta.url), tracePath] };
}

/** A private trace for one agent task: a logging wrapper around the stdio server plus the means to read and delete it. */
export function createToolTrace(): {
  server: { command: string; args: string[] };
  read(): ToolCall[];
  dispose(): void;
} {
  const directory = mkdtempSync(join(tmpdir(), "ebb-tool-trace-"));
  const tracePath = join(directory, "trace.jsonl");
  writeFileSync(tracePath, "", { mode: 0o600 });
  return {
    server: traceCommand(tracePath),
    read: () => readToolTrace(tracePath),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}

export function readToolTrace(tracePath: string): ToolCall[] {
  try {
    return readFileSync(tracePath, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as ToolCall);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url && process.argv[2]) {
  listenStdio(new TracingServer(process.argv[2]));
}
