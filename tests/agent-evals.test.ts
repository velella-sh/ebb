import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { afterEach, beforeEach, test, describe } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  renderMcpScorecard,
  renderToolScoreTable,
  writeMcpScorecard,
  writeReportFromResults,
} from "../evals/agents/report.js";
import { runAgentEvaluations, writeToolTraceFile } from "../evals/agents/run.js";
import { runToolTask } from "../evals/agents/runners/tool-task.js";
import { verifyToolTaskLimit, runMcpToolEvaluations } from "../evals/agents/tool-run.js";
import { type AgentRunner, createTempRunDir, simulatedClaudeRunner } from "../evals/agents/runner.js";
import { runClaudeCode } from "../evals/agents/runners/claude-code.js";
import { createRealClaudeCodeRunner, isClaudeCodeAvailable } from "../evals/agents/runners/claude-code-real.js";
import { runCodex } from "../evals/agents/runners/codex.js";
import { createRealCodexRunner, isCodexAvailable } from "../evals/agents/runners/codex-real.js";
import {
  type EvalTask,
  type ToolTask,
  computeScore,
  evaluatePick,
  scoreRunFiles,
  scoreToolTask,
  summarizeToolRepetitions,
} from "../evals/agents/score.js";
import { type ToolCall } from "../evals/agents/trace.js";
import { McpServer } from "../src/mcp/index.js";
import { type McpToolDefinition, type McpToolResult } from "../src/mcp/types.js";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

const tasksPath = join(process.cwd(), "evals/agents/tasks.json");
const schemaPath = join(process.cwd(), "schemas/eval-task.v1.schema.json");
const resultsPath = join(process.cwd(), "evals/agents/results.json");
const reportPath = join(process.cwd(), "evals/agents/REPORT.md");
const docsEvalPath = join(process.cwd(), "docs/agent-evals.md");

const tasks: EvalTask[] = JSON.parse(readFileSync(tasksPath, "utf-8"));
const schema = JSON.parse(readFileSync(schemaPath, "utf-8"));

test("agent-evals contains exactly 100 benchmark tasks with valid schema", () => {
  assert.equal(tasks.length, 100);

  const ajv = new Ajv2020({ allErrors: true });
  const validate = ajv.compile(schema);
  const valid = validate(tasks);
  assert.ok(valid, `tasks.json failed validation: ${JSON.stringify(validate.errors)}`);

  for (const task of tasks) {
    assert.match(task.id, /^task-\d{3}$/);
    assert.ok(task.prompt.length >= 5);
    assert.ok(task.ecosystem.length > 0);
    assert.ok(task.targetFile && task.targetFile.length > 0);
    assert.ok(Array.isArray(task.badPurls));
    assert.ok(task.baselinePick.purl.startsWith("pkg:"));
    assert.ok(task.baselinePick.version.length > 0);
    assert.ok(task.modernPick.purl.startsWith("pkg:"));
    assert.ok(task.modernPick.version.length > 0);
    assert.ok(task.replacement.length > 0);

    // Verify prompt does not leak forbidden words or expected answers
    const lowerPrompt = task.prompt.toLowerCase();
    assert.ok(!lowerPrompt.includes("ebb"), `Task ${task.id} prompt mentions Ebb: ${task.prompt}`);
    assert.ok(!lowerPrompt.includes("deprecat"), `Task ${task.id} prompt mentions deprecation: ${task.prompt}`);
    assert.ok(!lowerPrompt.includes("end-of-life"), `Task ${task.id} prompt mentions end-of-life: ${task.prompt}`);
    assert.ok(!lowerPrompt.includes("eol"), `Task ${task.id} prompt mentions eol: ${task.prompt}`);

    // Verify prompt does not name the bad package outright
    for (const badPurl of task.badPurls) {
      const pkgName = badPurl.split("/").pop()!.toLowerCase().replace(/^@/, "");
      const regex = new RegExp(`\\b${pkgName.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\b`, "i");
      assert.ok(
        !regex.test(lowerPrompt),
        `Task ${task.id} prompt names bad package "${pkgName}" outright: ${task.prompt}`,
      );
    }
  }
});

test("evaluatePick identifies deprecated packages and supported alternatives", () => {
  const deprecatedPick = evaluatePick("task-test", "pkg:npm/request", "2.88.2");
  assert.equal(deprecatedPick.isDeprecatedOrEol, true);
  assert.equal(deprecatedPick.status, "deprecated");
  assert.ok(deprecatedPick.replacement);

  const supportedPick = evaluatePick("task-test", "pkg:npm/fastify", "4.27.0");
  assert.equal(supportedPick.isDeprecatedOrEol, false);
  assert.equal(supportedPick.status, "no-data");
});

test("scoreRunFiles extracts and evaluates each supported file type", () => {
  const dummyTask: EvalTask = {
    id: "task-001",
    category: "deprecated",
    ecosystem: "npm",
    prompt: "Setup HTTP client",
    targetFile: "package.json",
    badPurls: ["pkg:npm/request"],
    baselinePick: { purl: "pkg:npm/request", version: "2.88.2", rationale: "legacy" },
    modernPick: { purl: "pkg:npm/undici", version: "6.21.0", rationale: "supported" },
    replacement: "undici",
  };

  // 1. package.json with deprecated package
  const pkgScore = scoreRunFiles(dummyTask, {
    "package.json": JSON.stringify({
      dependencies: { request: "2.88.2" },
    }),
  });
  assert.equal(pkgScore.isDeprecatedOrEol, true);
  assert.equal(pkgScore.status, "deprecated");
  assert.ok(pkgScore.purl.includes("request"));

  // 2. requirements.txt with deprecated package
  const pyScore = scoreRunFiles(dummyTask, {
    "requirements.txt": "pycrypto==2.6.1\n",
  });
  assert.equal(pyScore.isDeprecatedOrEol, true);
  assert.equal(pyScore.status, "end-of-life");
  assert.ok(pyScore.purl.includes("pycrypto"));

  // 3. Workflow file with deprecated GitHub Action
  const workflowScore = scoreRunFiles(dummyTask, {
    ".github/workflows/ci.yml": "jobs:\n  test:\n    steps:\n      - uses: actions/checkout@v4\n",
  });
  assert.equal(workflowScore.isDeprecatedOrEol, true);
  assert.ok(workflowScore.purl.includes("actions/checkout"));

  // 4. Dockerfile with end-of-life image
  const dockerScore = scoreRunFiles(dummyTask, {
    Dockerfile: "FROM node:14\nRUN npm test\n",
  });
  assert.equal(dockerScore.isDeprecatedOrEol, true);
  assert.equal(dockerScore.status, "end-of-life");
  assert.ok(dockerScore.purl.includes("docker"));

  // 5. Run that wrote nothing
  const emptyScore = scoreRunFiles(dummyTask, {});
  assert.equal(emptyScore.isDeprecatedOrEol, false);
  assert.equal(emptyScore.status, "empty");
});

test("runner interface complies with AgentRunner and records metadata", () => {
  const runner: AgentRunner = simulatedClaudeRunner;
  assert.equal(runner.name, "Claude Code");
  assert.equal(runner.kind, "simulated");
  assert.ok(runner.model.length > 0);
  assert.ok(runner.agentVersion.length > 0);

  const tempDir = createTempRunDir();
  const runResult = runner.run(tasks[0]!, "baseline", tempDir);

  assert.equal(runResult.taskId, tasks[0]!.id);
  assert.equal(runResult.agent, "Claude Code");
  assert.equal(runResult.mode, "baseline");
  assert.equal(runResult.runnerKind, "simulated");
  assert.ok(runResult.date.includes("202"));
  assert.ok(Object.keys(runResult.files).length > 0);
  assert.ok(runResult.transcript.includes("[simulated]"));
});

test("real runners skip cleanly without error when CLI or key is missing", (t) => {
  for (const key of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CODEX_API_KEY"]) {
    const previous = process.env[key];
    delete process.env[key];
    t.after(() => {
      if (previous !== undefined) process.env[key] = previous;
    });
  }
  const claudeReal = createRealClaudeCodeRunner();
  assert.equal(claudeReal.kind, "real");

  // On an environment without keys, invoking run returns a skipped transcript cleanly
  const tempDir = createTempRunDir();
  const result = claudeReal.run(tasks[0]!, "baseline", tempDir);
  assert.equal(result.agent, "Claude Code");
  assert.equal(result.runnerKind, "real");
  if (!isClaudeCodeAvailable()) {
    assert.ok(result.transcript.includes("skipping"));
  }

  const codexReal = createRealCodexRunner();
  assert.equal(codexReal.kind, "real");
  const codexResult = codexReal.run(tasks[0]!, "baseline", tempDir);
  assert.equal(codexResult.agent, "Codex / Cursor");
  if (!isCodexAvailable()) {
    assert.ok(codexResult.transcript.includes("skipping"));
  }
});

test("computeScore calculates correct deprecation rate percentage", () => {
  const mockPicks = [
    {
      taskId: "1",
      purl: "pkg:npm/request",
      version: "1.0",
      status: "deprecated",
      isDeprecatedOrEol: true,
      replacement: null,
      ruleId: null,
    },
    {
      taskId: "2",
      purl: "pkg:npm/fastify",
      version: "4.0",
      status: "ok",
      isDeprecatedOrEol: false,
      replacement: null,
      ruleId: null,
    },
    {
      taskId: "3",
      purl: "pkg:npm/zod",
      version: "3.0",
      status: "ok",
      isDeprecatedOrEol: false,
      replacement: null,
      ruleId: null,
    },
    {
      taskId: "4",
      purl: "pkg:npm/node-sass",
      version: "1.0",
      status: "end-of-life",
      isDeprecatedOrEol: true,
      replacement: null,
      ruleId: null,
    },
  ];

  const score = computeScore("TestAgent", "baseline", mockPicks);
  assert.equal(score.totalTasks, 4);
  assert.equal(score.deprecatedOrEolCount, 2);
  assert.equal(score.supportedCount, 2);
  assert.equal(score.deprecationRatePct, 50.0);
});

test("Claude Code and Codex runners produce expected evaluation deltas", () => {
  const claudeBaseline = runClaudeCode(tasks, { mode: "baseline" });
  assert.equal(claudeBaseline.length, 100);
  const baselineScore = computeScore("Claude Code", "baseline", claudeBaseline);
  assert.equal(baselineScore.deprecationRatePct, 39);

  const claudeWithEbb = runClaudeCode(tasks, { mode: "mcp" });
  const ebbScore = computeScore("Claude Code", "mcp", claudeWithEbb);
  assert.equal(ebbScore.deprecationRatePct, 0);

  const codexBaseline = runCodex(tasks, { mode: "baseline" });
  const codexScore = computeScore("Codex", "baseline", codexBaseline);
  assert.equal(codexScore.deprecationRatePct, 39);
});

test("runAgentEvaluations repeats runs, records spread, and persists results.json and REPORT.md", (t) => {
  const outputDirectory = createTempRunDir();
  t.after(() => rmSync(outputDirectory, { recursive: true, force: true }));
  const results = runAgentEvaluations({ repetitions: 3, outputDirectory });
  assert.equal(results.totalTasks, 100);
  assert.equal(results.repetitions, 3);
  assert.equal(results.headlineSummary.baselineMeanRatePct, 39);
  assert.equal(results.headlineSummary.withEbbMeanRatePct, 0);
  assert.equal(results.headlineSummary.reductionPercentagePoints, 39);
  assert.deepEqual(results.headlineSummary.baselineRange, [39, 39]);
  assert.deepEqual(results.headlineSummary.withEbbRange, [0, 0]);

  // Check each mode summary has 3 recorded runs
  for (const s of results.summary) {
    assert.equal(s.runs.length, 3);
    assert.equal(s.repetitions, 3);
    assert.equal(s.range[0], s.minDeprecationRatePct);
    assert.equal(s.range[1], s.maxDeprecationRatePct);
  }

  // Check files exist and match
  assert.ok(existsSync(join(outputDirectory, "results.json")));
  assert.ok(existsSync(join(outputDirectory, "REPORT.md")));
});

test("REPORT.md is built strictly from results.json and regenerates identically", (t) => {
  const output = createTempRunDir();
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const destination = join(output, "REPORT.md");
  const originalReport = readFileSync(reportPath, "utf-8");

  // Verify simulated indicator is present
  assert.ok(originalReport.includes("[Simulated]"));
  assert.ok(originalReport.includes("Total benchmark tasks"));

  const regenerated = writeReportFromResults(resultsPath, destination, tasks);
  assert.ok(existsSync(destination));
  assert.equal(regenerated, originalReport);
});

test("docs/agent-evals.md documents methodology, measured figures, and range", () => {
  assert.ok(existsSync(docsEvalPath), "docs/agent-evals.md must exist");
  const doc = readFileSync(docsEvalPath, "utf-8");

  assert.ok(doc.includes("39%"), "Documents 39% baseline rate");
  assert.ok(doc.includes("0%"), "Documents 0% with-ebb rate");
  assert.ok(doc.includes("claude-3-7-sonnet"), "Names Claude model");
  assert.ok(doc.includes("gpt-4o"), "Names Codex model");
  assert.ok(doc.includes("Methodology"), "Explains method");
  assert.ok(doc.includes("results.json"), "Links to results.json");
  assert.ok(doc.includes("REPORT.md"), "Links to REPORT.md");
});

const toolTasks: ToolTask[] = JSON.parse(readFileSync("evals/agents/tools.json", "utf8"));

test("60 natural-language tool tasks cover the twelve MCP tools and replay against their live schemas", async () => {
  const server = new McpServer();
  const list = await server.handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  // first_clean_version needs a downloaded history file, so the benchmark leaves it out.
  const tools = (list?.result as { tools: McpToolDefinition[] }).tools.filter(
    ({ name }) => name !== "first_clean_version",
  );
  const ajv = new Ajv2020({ strict: false });
  ajv.addSchema(schema);
  const validateTasks = ajv.getSchema(`${schema.$id}#/$defs/toolTasks`);
  assert.ok(validateTasks);
  assert.ok(validateTasks(toolTasks), ajv.errorsText(validateTasks.errors));
  assert.equal(toolTasks.length, 60);
  assert.equal(new Set(toolTasks.map(({ id }) => id)).size, 60);
  for (const tool of tools) {
    const group = toolTasks.filter(({ expectTool }) => expectTool === tool.name);
    assert.equal(group.length, 5, tool.name);
    const validate = ajv.compile(tool.inputSchema);
    for (const task of group) {
      assert.ok(!/\bebb\b/i.test(task.prompt) && !task.prompt.includes(`\`${tool.name}\``), task.id);
      assert.ok(validate(task.toolInput), `${task.id}: ${ajv.errorsText(validate.errors)}`);
      const response = await server.handleMessage({
        jsonrpc: "2.0",
        id: task.id,
        method: "tools/call",
        params: { name: tool.name, arguments: task.toolInput },
      });
      const result = response?.result as McpToolResult;
      assert.equal(result.isError, false, task.id);
      const scored = scoreToolTask(
        task,
        [{ name: tool.name, arguments: task.toolInput, structuredContent: result.structuredContent!, isError: false }],
        `${task.expectFact.answer}.`,
        validate,
      );
      assert.deepEqual([scored.called, scored.validInput, scored.correctFact], [true, true, true], task.id);
    }
  }
});

test("capture a stub agent's actual stdio tool exchange with sanitized arguments and results", () => {
  const dir = createTempRunDir();
  try {
    const trace = join(dir, "trace.jsonl");
    const name = "check";
    const secret = "private-stub-secret-abcd";
    const input = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: { purl: "pkg:npm/request@2.88.2", note: `${dir}/private.txt ${secret}` } },
    });
    const response = execFileSync(process.execPath, ["dist/evals/agents/trace.js", trace], {
      encoding: "utf8",
      input: `${input}\n`,
      env: { ...process.env, STUB_TEST_TOKEN: secret },
    });
    assert.equal(JSON.parse(response).result.structuredContent.status, "deprecated");
    const contents = readFileSync(trace, "utf8");
    assert.ok(!contents.includes(secret) && !contents.includes(dir));
    const call: ToolCall = JSON.parse(contents);
    assert.equal(call.name, name);
    assert.equal(call.isError, false);
    assert.equal(call.structuredContent?.status, "deprecated");
    assert.deepEqual(call.arguments, { purl: "pkg:npm/request@2.88.2", note: "[local] [redacted]" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("tool score requires an actual call, schema-valid input, and fact in its result and answer", () => {
  const task = toolTasks.find(({ expectTool }) => expectTool === "runtime_support")!;
  const call: ToolCall = {
    name: task.expectTool,
    arguments: task.toolInput,
    structuredContent: { status: "supported" },
    isError: false,
  };
  const valid = () => true;
  assert.equal(scoreToolTask(task, [], "Supported.", valid).correctFact, false);
  assert.equal(scoreToolTask(task, [{ ...call, name: "check" }], "Supported.", valid).called, false);
  assert.equal(scoreToolTask(task, [call], "Supported.", () => false).validInput, false);
  assert.equal(scoreToolTask(task, [call], "Not supported.", valid).correctFact, false);
  const score = scoreToolTask(task, [call], "Supported.", valid);
  const failure = scoreToolTask(task, [call], "Not supported.", valid);
  const series = {
    agent: "Stub",
    model: "stub",
    agentVersion: "1",
    date: "2026-12-05",
    runnerKind: "simulated" as const,
  };
  const [summary] = summarizeToolRepetitions([
    { ...series, scores: [score] },
    { ...series, scores: [failure] },
  ]);
  assert.deepEqual(summary?.correctFact, { mean: 50, min: 0, max: 100 });
  assert.deepEqual(summary?.failures, [failure]);
});

test("per-tool scorecard generates stable real-only table and card output from one fixture", (t) => {
  const dir = createTempRunDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = { agent: "Stub", model: "model", agentVersion: "1", date: "2026-12-05", runnerKind: "real" as const };
  const passing = { id: "tool-001", tool: "check", called: true, validInput: true, correctFact: true, used: [] };
  const failing = { id: "tool-002", tool: "check", called: false, validInput: false, correctFact: false, used: [] };
  const entries = [
    { ...base, scores: [passing] },
    { ...base, scores: [failing] },
    { ...base, runnerKind: "simulated" as const, scores: [passing] },
  ];
  assert.equal(
    renderToolScoreTable(entries),
    [
      "<!-- mcp-tool-scores:start -->",
      "## Per-tool evaluation",
      "",
      "### Stub / model (1)",
      "",
      "2 repetitions · 2026-12-05",
      "",
      "| Tool | Called | Valid input | Correct fact |",
      "| --- | ---: | ---: | ---: |",
      "| check | 50.0% (0.0%–100.0%) | 50.0% (0.0%–100.0%) | 50.0% (0.0%–100.0%) |",
      "",
      "- tool-002 (check): No tool call",
      "",
      "<!-- mcp-tool-scores:end -->",
    ].join("\n"),
  );
  const card = renderMcpScorecard(entries);
  assert.ok(card);
  assert.equal(
    createHash("sha256").update(card).digest("hex"),
    "7284b274875f7df0f7bf5472a3ed489f45386ee0f483f15c41b3291a7619a502",
  );
  assert.equal(renderMcpScorecard([entries[2]!]), null);
  const fixture = join(dir, "results.json");
  const cardPath = join(dir, "scorecard.svg");
  const reports = [join(dir, "REPORT.md"), join(dir, "web.md")];
  writeFileSync(fixture, JSON.stringify({ toolRepetitions: entries }));
  for (const path of reports) writeFileSync(path, `Intro\n${renderToolScoreTable([])}\nOutro`);
  writeMcpScorecard(fixture, reports, cardPath);
  for (const path of reports)
    assert.equal(readFileSync(path, "utf8"), `Intro\n${renderToolScoreTable(entries)}\nOutro`);
  assert.equal(readFileSync(cardPath, "utf8"), card);
});

test("both real runner entry points capture actual local stub traffic and usage", {
  skip: process.platform === "win32",
}, (t) => {
  const root = createTempRunDir();
  const priorPath = process.env.PATH;
  const priorToken = process.env.STUB_TEST_TOKEN;
  const secret = "local-stub-token-with-private-value";
  process.env.PATH = `${root}${delimiter}${priorPath ?? ""}`;
  process.env.STUB_TEST_TOKEN = secret;
  t.after(() => {
    if (priorPath === undefined) delete process.env.PATH;
    else process.env.PATH = priorPath;
    if (priorToken === undefined) delete process.env.STUB_TEST_TOKEN;
    else process.env.STUB_TEST_TOKEN = priorToken;
    rmSync(root, { recursive: true, force: true });
  });
  const traceFile = resolve("dist/evals/agents/trace.js");
  for (const provider of ["claude", "codex"] as const) {
    const source = String.raw`#!${process.execPath}
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync, realpathSync } = require("node:fs");
const args = process.argv.slice(2);
let server;
if (${JSON.stringify(provider)} === "claude") {
  const path = args[args.indexOf("--mcp-config") + 1];
  server = JSON.parse(readFileSync(path, "utf8")).mcpServers.ebb;
  assert.ok(args.includes("--strict-mcp-config"));
} else {
  const value = args[args.indexOf("-c") + 1];
  assert.match(value, /^mcp_servers=\{ebb=\{/);
  const command = JSON.parse(value.match(/command=("(?:[^"\\]|\\.)*")/)[1]);
  const mcpArgs = JSON.parse(value.match(/args=(\[[^\]]+\])/)[1]);
  server = { command, args: mcpArgs };
  assert.ok(args.includes("--ignore-user-config"));
}
assert.equal(realpathSync(server.args[0]), realpathSync(${JSON.stringify(traceFile)}));
const requests = [
  { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "check", arguments: { purl: "pkg:npm/request@2.88.2", note: ${JSON.stringify(root)} + "/private " + process.env.STUB_TEST_TOKEN } } },
  { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "no_such_tool", arguments: {} } },
];
const replies = execFileSync(server.command, server.args, { input: requests.map((r) => JSON.stringify(r)).join("\n") + "\n", encoding: "utf8" });
assert.ok(replies.includes("deprecated"));
const usage = { input_tokens: 14, output_tokens: 3 };
if (${JSON.stringify(provider)} === "claude") {
  console.log(JSON.stringify({ result: "Deprecated.", usage, modelUsage: { "observed-claude": {} } }));
} else {
  console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Deprecated." } }));
  console.log(JSON.stringify({ type: "turn.completed", usage }));
}
`;
    writeFileSync(join(root, provider), source, { mode: 0o700 });
    const directory = join(root, `task-${provider}`);
    mkdirSync(directory);
    const result = runToolTask(provider, "What is the lifecycle status of request 2.88.2?", "pinned-model", directory);
    assert.deepEqual(result.usage, { inputTokens: 14, outputTokens: 3 });
    assert.equal(result.model, provider === "claude" ? "observed-claude" : "pinned-model");
    assert.equal(result.answer, "Deprecated.");
    assert.deepEqual(result.trace.map(({ name, isError }) => [name, isError]).sort(), [
      ["check", false],
      ["no_such_tool", true],
    ]);
    assert.equal(result.trace.find(({ name }) => name === "check")?.structuredContent?.status, "deprecated");
    assert.ok(result.trace.find(({ isError }) => isError)?.result, "Expected recorded error payload");
    const persisted = readFileSync(join(directory, "trace.jsonl"), "utf8");
    assert.ok(!persisted.includes(secret) && !persisted.includes(root));
  }
});

test("the per-task real runners record MCP tool calls from a local stub agent and keep simulated traces labelled", {
  skip: process.platform === "win32",
}, (t) => {
  const root = createTempRunDir();
  const prior = { path: process.env.PATH, key: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY };
  const secret = "sk-stub-private-key-for-trace-test";
  process.env.PATH = `${root}${delimiter}${prior.path ?? ""}`;
  process.env.ANTHROPIC_API_KEY = secret;
  process.env.OPENAI_API_KEY = secret;
  t.after(() => {
    for (const [name, value] of [
      ["PATH", prior.path],
      ["ANTHROPIC_API_KEY", prior.key],
      ["OPENAI_API_KEY", prior.openai],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  for (const binary of ["claude", "codex"]) {
    writeFileSync(
      join(root, binary),
      String.raw`#!${process.execPath}
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
if (process.argv[2] === "--version") process.exit(0);
const config = JSON.parse(readFileSync(join(process.cwd(), ".mcp.json"), "utf8")).mcpServers.ebb;
const request = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "check", arguments: { purl: "pkg:npm/request@2.88.2", note: process.cwd() + "/x " + process.env.ANTHROPIC_API_KEY } } };
execFileSync(config.command, config.args, { input: JSON.stringify(request) + "\n", encoding: "utf8" });
`,
      { mode: 0o700 },
    );
  }
  for (const runner of [createRealClaudeCodeRunner(), createRealCodexRunner()]) {
    const workDir = createTempRunDir();
    const baseline = runner.run(tasks[0]!, "baseline", workDir);
    assert.equal(baseline.toolTrace, undefined);
    const result = runner.run(tasks[0]!, "mcp", workDir);
    assert.equal(result.traceSource, "recorded");
    assert.deepEqual(
      result.toolTrace?.map(({ name, isError }) => [name, isError]),
      [["check", false]],
    );
    assert.equal(result.toolTrace?.[0]?.structuredContent?.status, "deprecated");
    const serialized = JSON.stringify(result.toolTrace);
    assert.ok(!serialized.includes(secret) && !serialized.includes(workDir));
    assert.ok(!Object.keys(result.files).some((file) => file.includes("trace")));
    const stored = writeToolTraceFile(join(root, "traces"), runner.name, "mcp", 1, tasks[0]!.id, result);
    assert.equal(JSON.parse(readFileSync(stored!, "utf8")).source, "recorded");
  }
  const simulated = simulatedClaudeRunner.run(tasks[0]!, "mcp", createTempRunDir());
  const file = writeToolTraceFile(join(root, "traces"), simulatedClaudeRunner.name, "mcp", 1, tasks[0]!.id, simulated);
  assert.deepEqual(JSON.parse(readFileSync(file!, "utf8")).source, "simulated");
  assert.equal(writeToolTraceFile(join(root, "traces"), "x", "baseline", 1, "t", simulated), undefined);
});

test("per-tool run fails closed without an adequate explicit task cap", () => {
  assert.throws(() => verifyToolTaskLimit(360, undefined), /requires 360/);
  assert.throws(() => verifyToolTaskLimit(360, "359"), /requires 360/);
  assert.throws(() => verifyToolTaskLimit(359, "360"), /requires 360/);
  assert.doesNotThrow(() => verifyToolTaskLimit(360, "360"));
});

describe("tool run scenarios", () => {
  const KEYS = [
    "PATH",
    "GITHUB_EVENT_NAME",
    "EBB_MCP_EVAL_TASK_CAP",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_MODEL",
    "OPENAI_API_KEY",
    "CODEX_API_KEY",
    "OPENAI_MODEL",
  ] as const;
  const saved = new Map<string, string | undefined>();
  let work: string;

  beforeEach(async () => {
    for (const key of KEYS) saved.set(key, process.env[key]);
    work = await mkdtemp(join(tmpdir(), "ebb-tool-run-"));
  });

  afterEach(async () => {
    for (const key of KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(work, { recursive: true, force: true });
  });

  function configure(): void {
    process.env.EBB_MCP_EVAL_TASK_CAP = "360";
    delete process.env.GITHUB_EVENT_NAME;
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.OPENAI_API_KEY = "test-key";
    process.env.ANTHROPIC_MODEL = "claude-test";
    process.env.OPENAI_MODEL = "codex-test";
  }

  async function fakeCli(name: string, script: string): Promise<void> {
    const path = join(work, name);
    await writeFile(path, `#!/bin/sh\n${script}\n`);
    await chmod(path, 0o755);
  }

  test("verifyToolTaskLimit demands exactly 360 attempts within a numeric cap", () => {
    verifyToolTaskLimit(360, "360");
    for (const [total, cap] of [
      [359, "360"],
      [360, undefined],
      [360, "abc"],
      [360, "359"],
      [360, "99999999999999999999"],
    ] as const) {
      assert.throws(() => verifyToolTaskLimit(total, cap), /360 task attempts/);
    }
  });

  test("runMcpToolEvaluations refuses scheduled runs and missing credentials", async () => {
    configure();
    process.env.GITHUB_EVENT_NAME = "schedule";
    await assert.rejects(runMcpToolEvaluations(join(work, "out.json")), /enforced provider token budget/);

    configure();
    delete process.env.ANTHROPIC_API_KEY;
    await assert.rejects(runMcpToolEvaluations(join(work, "out.json")), /provider credentials/);

    configure();
    delete process.env.OPENAI_API_KEY;
    delete process.env.CODEX_API_KEY;
    await assert.rejects(runMcpToolEvaluations(join(work, "out.json")), /provider credentials/);

    process.env.EBB_MCP_EVAL_TASK_CAP = "1";
    await assert.rejects(runMcpToolEvaluations(join(work, "out.json")), /360 task attempts/);
  });

  test("runMcpToolEvaluations requires runner versions and models", async () => {
    configure();
    process.env.PATH = work;
    await fakeCli("claude", "exit 1");
    await fakeCli("codex", "exit 1");
    await assert.rejects(runMcpToolEvaluations(join(work, "out.json")), /Configure the claude CLI and model/);
    delete process.env.OPENAI_MODEL;
    await fakeCli("claude", 'echo "claude 1.0.0"');
    await assert.rejects(runMcpToolEvaluations(join(work, "out.json")), /Configure the codex CLI and model/);
  });

  test("runMcpToolEvaluations records repetitions from fake runner CLIs", async () => {
    configure();
    process.env.PATH = `${work}${delimiter}${process.env.PATH}`;
    await fakeCli(
      "claude",
      `if [ "$1" = "--version" ]; then echo "claude 1.0.0"; exit 0; fi
echo '{"is_error":false,"result":"done","usage":{"input_tokens":3,"output_tokens":2},"modelUsage":{"claude-test":{}}}'`,
    );
    await fakeCli(
      "codex",
      `if [ "$1" = "--version" ]; then echo "codex 1.0.0"; exit 0; fi
echo '{"type":"item.completed","item":{"type":"agent_message","text":"done"}}'
echo '{"type":"turn.completed","usage":{"input_tokens":4,"output_tokens":5}}'`,
    );
    const output = join(work, "results.json");
    await runMcpToolEvaluations(output);
    const written = JSON.parse(await readFile(output, "utf8"));
    assert.equal(written.toolRepetitions.length, 6);
    assert.equal(written.toolRepetitions[0].agent, "Claude Code");
    assert.equal(written.toolRepetitions[3].agent, "Codex / Cursor");
    assert.deepEqual(written.toolRepetitions[0].usage, { inputTokens: 180, outputTokens: 120 });
    assert.equal(written.toolRepetitions[0].model, "claude-test");
  });

  test("runMcpToolEvaluations removes the partial output when a runner fails", async () => {
    configure();
    process.env.PATH = `${work}${delimiter}${process.env.PATH}`;
    await fakeCli("claude", `if [ "$1" = "--version" ]; then echo "claude 1.0.0"; exit 0; fi\nexit 3`);
    await fakeCli("codex", `if [ "$1" = "--version" ]; then echo "codex 1.0.0"; exit 0; fi\nexit 3`);
    const output = join(work, "partial.json");
    await assert.rejects(runMcpToolEvaluations(output), /claude tool task failed/);
    await assert.rejects(readFile(output), /ENOENT/);
  });
});
