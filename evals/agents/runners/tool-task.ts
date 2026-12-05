import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ToolCall, readToolTrace, redactTraceText, traceCommand } from "../trace.js";

type Provider = "claude" | "codex";

function parseOutput(line: string) {
  try {
    return JSON.parse(line);
  } catch {
    throw new Error("The agent CLI did not produce the configured JSON output.");
  }
}

export interface ToolTaskRun {
  answer: string;
  trace: ToolCall[];
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export function runToolTask(provider: Provider, prompt: string, model: string, taskDirectory: string): ToolTaskRun {
  const workspace = join(taskDirectory, "workspace");
  mkdirSync(workspace);
  const tracePath = join(taskDirectory, "trace.jsonl");
  writeFileSync(tracePath, "", { mode: 0o600 });
  const server = traceCommand(tracePath);
  const config = join(taskDirectory, "mcp.json");
  let args: string[];
  if (provider === "claude") {
    writeFileSync(config, JSON.stringify({ mcpServers: { ebb: server } }), { mode: 0o600 });
    args = [
      "--print",
      "--output-format",
      "json",
      "--model",
      model,
      "--no-session-persistence",
      "--setting-sources",
      "",
      "--tools",
      "",
      "--strict-mcp-config",
      "--mcp-config",
      config,
      "--allowedTools",
      "mcp__ebb__*",
      "--",
      prompt,
    ];
  } else {
    args = [
      "exec",
      "--json",
      "--model",
      model,
      "--skip-git-repo-check",
      "--ephemeral",
      "--ignore-user-config",
      "--sandbox",
      "read-only",
      "--disable",
      "shell_tool",
      "-c",
      `mcp_servers={ebb={command=${JSON.stringify(server.command)},args=${JSON.stringify(server.args)},required=true}}`,
      "-c",
      'web_search="disabled"',
      "--",
      prompt,
    ];
  }
  const result = spawnSync(provider, args, {
    cwd: workspace,
    env: { ...process.env, CI: "true" },
    timeout: 90_000,
    maxBuffer: 8 * 1024 * 1024,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.status !== 0 || result.error) {
    throw new Error(
      `${provider} tool task failed (${result.error && "code" in result.error ? result.error.code : result.status}).`,
    );
  }

  let answer: unknown;
  let input: unknown;
  let output: unknown;
  let reportedModel = model;
  if (provider === "claude") {
    const reply = parseOutput(result.stdout);
    if (reply.is_error) throw new Error("Claude returned a failed tool task.");
    answer = reply.result;
    const usage = reply.usage;
    if (Number.isSafeInteger(usage?.input_tokens)) {
      input = usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    }
    output = usage?.output_tokens;
    const models = Object.keys(reply.modelUsage ?? {});
    if (models.length) reportedModel = models.sort().join(", ");
  } else {
    const events = result.stdout.trim().split("\n").map(parseOutput).reverse();
    const completed = events.find((event) => event.type === "turn.completed");
    answer = events.find((event) => event.type === "item.completed" && event.item?.type === "agent_message")?.item.text;
    input = completed?.usage?.input_tokens;
    output = completed?.usage?.output_tokens;
  }
  if (
    typeof answer !== "string" ||
    !answer.trim() ||
    typeof input !== "number" ||
    !Number.isSafeInteger(input) ||
    input < 0 ||
    typeof output !== "number" ||
    !Number.isSafeInteger(output) ||
    output < 0
  ) {
    throw new Error(`${provider} returned an incomplete answer or token usage report.`);
  }
  return {
    answer: redactTraceText(answer),
    trace: readToolTrace(tracePath),
    model: redactTraceText(reportedModel),
    usage: { inputTokens: input, outputTokens: output },
  };
}

export function toolRunnerVersion(provider: Provider): string | undefined {
  const result = spawnSync(provider, ["--version"], { encoding: "utf8", timeout: 5_000 });
  return result.status === 0 ? redactTraceText(result.stdout.trim()) || undefined : undefined;
}
