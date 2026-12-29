import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { McpServer } from "../../src/mcp/index.js";
import type { McpToolDefinition } from "../../src/mcp/types.js";
import { createTempRunDir } from "./runner.js";
import { runToolTask, toolRunnerVersion } from "./runners/tool-task.js";
import { type ToolRepetition, type ToolTask, scoreToolTask } from "./score.js";
import type { FullBenchmarkResults } from "./run.js";

const evalDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../../../evals/agents");
const repetitions = 3;
const providers = ["claude", "codex"] as const;

export function verifyToolTaskLimit(total: number, cap: string | undefined): void {
  if (total !== 360 || !cap || !/^\d+$/u.test(cap) || !Number.isSafeInteger(Number(cap)) || total > Number(cap)) {
    throw new Error(
      `The two-runner MCP benchmark requires 360 task attempts within EBB_MCP_EVAL_TASK_CAP (requested ${total}).`,
    );
  }
}

export async function runMcpToolEvaluations(output: string): Promise<void> {
  const tasks: ToolTask[] = JSON.parse(readFileSync(join(evalDirectory, "tools.json"), "utf8"));
  verifyToolTaskLimit(tasks.length * repetitions * providers.length, process.env.EBB_MCP_EVAL_TASK_CAP);
  if (process.env.GITHUB_EVENT_NAME === "schedule") {
    throw new Error("Scheduled MCP evaluation requires an enforced provider token budget.");
  }
  if (!process.env.ANTHROPIC_API_KEY || (!process.env.OPENAI_API_KEY && !process.env.CODEX_API_KEY)) {
    throw new Error("Both real runners require configured provider credentials.");
  }
  const models = { claude: process.env.ANTHROPIC_MODEL, codex: process.env.OPENAI_MODEL };
  const names = { claude: "Claude Code", codex: "Codex / Cursor" };
  const configurations = providers.map((provider) => {
    const version = toolRunnerVersion(provider);
    const model = models[provider];
    if (!version || !model) throw new Error(`Configure the ${provider} CLI and model before recording tool tasks.`);
    return { provider, version, model };
  });

  const server = new McpServer();
  const response = await server.handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const listed = (response?.result as { tools: McpToolDefinition[] }).tools;
  // first_clean_version needs a downloaded history file, so the benchmark leaves it out.
  const tools = listed.filter(({ name }) => name !== "first_clean_version");
  const ajv = new Ajv2020({ strict: false });
  const validators = new Map(tools.map((tool) => [tool.name, ajv.compile(tool.inputSchema)]));
  if (validators.size !== 12) throw new Error("Expected twelve tools in the MCP benchmark server.");
  for (const [tool, validator] of validators) {
    const group = tasks.filter(({ expectTool, toolInput }) => expectTool === tool && validator(toolInput));
    if (group.length !== 5) throw new Error(`Expected five schema-valid tasks for ${tool}.`);
  }
  if (new Set(tasks.map(({ id }) => id)).size !== tasks.length) throw new Error("Duplicate MCP benchmark task IDs.");

  const results: FullBenchmarkResults = JSON.parse(readFileSync(join(evalDirectory, "results.json"), "utf8"));
  const file = openSync(output, "wx", 0o600);
  const completed: ToolRepetition[] = [];
  let scratch: string | undefined;
  let saved = false;
  try {
    scratch = createTempRunDir();
    for (const { provider, version, model } of configurations) {
      for (let attempt = 0; attempt < repetitions; attempt++) {
        const date = new Date().toISOString();
        const scores = [];
        const observedModels = new Set<string>();
        let inputTokens = 0;
        let outputTokens = 0;
        for (const task of tasks) {
          const directory = mkdtempSync(join(scratch, "task-"));
          try {
            const result = runToolTask(provider, task.prompt, model, directory);
            observedModels.add(result.model);
            inputTokens += result.usage.inputTokens;
            outputTokens += result.usage.outputTokens;
            scores.push(scoreToolTask(task, result.trace, result.answer, validators.get(task.expectTool)!));
          } finally {
            rmSync(directory, { recursive: true, force: true });
          }
        }
        completed.push({
          agent: names[provider],
          agentVersion: version,
          model: [...observedModels].sort().join(", "),
          date,
          runnerKind: "real",
          scores,
          usage: { inputTokens, outputTokens },
        });
      }
    }
    writeFileSync(file, `${JSON.stringify({ ...results, toolRepetitions: completed }, null, 2)}\n`);
    saved = true;
  } finally {
    closeSync(file);
    if (!saved) rmSync(output, { force: true });
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}
