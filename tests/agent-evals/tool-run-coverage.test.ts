import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { runMcpToolEvaluations, verifyToolTaskLimit } from "../../evals/agents/tool-run.js";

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
  process.env.EBB_MCP_EVAL_TASK_CAP = "300";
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

test("verifyToolTaskLimit demands exactly 300 attempts within a numeric cap", () => {
  verifyToolTaskLimit(300, "300");
  for (const [total, cap] of [
    [299, "300"],
    [300, undefined],
    [300, "abc"],
    [300, "299"],
    [300, "99999999999999999999"],
  ] as const) {
    assert.throws(() => verifyToolTaskLimit(total, cap), /300 task attempts/);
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
  await assert.rejects(runMcpToolEvaluations(join(work, "out.json")), /300 task attempts/);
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
  assert.deepEqual(written.toolRepetitions[0].usage, { inputTokens: 150, outputTokens: 100 });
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
