import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { FullBenchmarkResults } from "./run.js";
import { type EvalTask, type ToolRepetition, summarizeToolRepetitions } from "./score.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const defaultResultsPath = join(__dirname, "../../../evals/agents/results.json");
const defaultReportPath = join(__dirname, "../../../evals/agents/REPORT.md");

/**
 * Builds the complete Markdown report content strictly from benchmark results and tasks.
 */
export function generateMarkdownReport(results: FullBenchmarkResults, tasks?: EvalTask[]): string {
  const lines: string[] = [
    "# Ebb Agent Evaluations Report",
    "",
    "> Benchmark evaluating AI coding agents on dependency and runtime selection tasks with and without Ebb lifecycle checks.",
    "",
    "## Status",
    "",
    "The evaluation benchmarks unassisted agents against agents equipped with Ebb lifecycle checks (via MCP server or official agent skill). Rows executed via simulated runners are explicitly labelled `[Simulated]`. Real runs are triggered through the manual GitHub Actions workflow with authenticated API credentials.",
    "",
    "## Evaluation scope",
    "",
    `- **Total benchmark tasks:** ${results.totalTasks}`,
    `- **Repetitions per mode:** ${results.repetitions} (mean and range reported across runs)`,
    "",
    "## Benchmark Matrix",
    "",
    "Compare rows measured with the same runner and model. Simulated rows exercise the scoring pipeline and do not measure live agent accuracy.",
    "",
    "| Agent | Mode | Runner | Model | Version | Reps | Deprecated / EOL (Mean) | Deprecation Rate (Mean) | Range |",
    "|:---|:---|:---:|:---|:---:|:---:|:---:|:---:|:---:|",
  ];

  for (const s of results.summary) {
    const meanDeprecated =
      s.runs.length > 0
        ? Math.round((s.runs.reduce((acc, r) => acc + r.deprecatedOrEolCount, 0) / s.runs.length) * 10) / 10
        : 0;
    const runnerBadge = s.runnerKind === "simulated" ? "[Simulated]" : "Real";
    lines.push(
      `| ${s.agent} | \`${s.mode}\` | ${runnerBadge} | ${s.model} | ${s.agentVersion} | ${s.repetitions} | ${meanDeprecated} / ${results.totalTasks} | **${s.meanDeprecationRatePct}%** | ${s.minDeprecationRatePct}% - ${s.maxDeprecationRatePct}% |`,
    );
  }

  if (tasks && tasks.length > 0) {
    const ecosystemBreakdown = new Map<string, number>();
    for (const t of tasks) {
      ecosystemBreakdown.set(t.ecosystem, (ecosystemBreakdown.get(t.ecosystem) || 0) + 1);
    }

    lines.push(
      "",
      "## Task Distribution by Ecosystem",
      "",
      "| Ecosystem | Tasks Count | Share |",
      "|:---|:---:|:---:|",
    );

    for (const [eco, count] of ecosystemBreakdown.entries()) {
      const pct = Math.round((count / tasks.length) * 100);
      lines.push(`| \`${eco}\` | ${count} | ${pct}% |`);
    }
  }

  lines.push("", renderToolScoreTable(results.toolRepetitions ?? []));

  lines.push(
    "",
    "## Methodology",
    "",
    "1. **Task Selection**: 100 realistic prompts across NPM, PyPI, GitHub Actions, Container base images, and generic runtimes. Prompts describe requirements functionally without naming deprecated components or mentioning Ebb.",
    "2. **Evaluation by File Outputs**: Agents execute in an isolated temp directory. Scoring reads strictly from the generated files (`package.json`, `requirements.txt`, workflow YAML, `Dockerfile`) and checks every declared dependency against Ebb's active lifecycle rules. Prose text is never scored.",
    "3. **Repeated Runs and Variance**: Each task and mode is evaluated across multiple repetitions ($n \\ge 3$). The report displays the mean deprecation rate alongside the minimum and maximum spread across runs.",
    "4. **Tested Configurations**:",
    "   - **Baseline**: Standard unassisted agent code generation.",
    "   - **MCP**: Agent equipped with Ebb MCP server tools (`check`, `check_install`, `replacement_for`).",
    "   - **Skill**: Agent equipped with the official Ebb `check-before-add` agent skill.",
    "",
    "## Known Limits",
    "",
    "- **Simulated vs Real Runs**: Simulated runners provide deterministic CI verification without incurring API fees. Real runs require API tokens and execute via the manual workflow.",
    "- **Agent Non-Determinism**: Real LLM completions exhibit variance across runs; the reported range is the observed minimum and maximum across repetitions.",
    "- **Offline Sandbox**: Real runs must have network access for agent LLM calls while the Ebb library evaluates lifecycle data completely offline.",
    "",
    "## Reproducibility",
    "",
    "This benchmark can be re-run reproducibly using:",
    "```bash",
    "npm run eval:agents",
    "```",
    "",
  );

  return lines.join("\n");
}

/**
 * Regenerates REPORT.md strictly from results.json.
 */
export function writeReportFromResults(
  resultsPath: string = defaultResultsPath,
  reportPath: string = defaultReportPath,
  tasks?: EvalTask[],
): string {
  const raw = readFileSync(resultsPath, "utf-8");
  const results: FullBenchmarkResults = JSON.parse(raw);
  const markdown = generateMarkdownReport(results, tasks);
  writeFileSync(reportPath, markdown, "utf-8");
  return markdown;
}

const realRepetitions = (repetitions: readonly ToolRepetition[]) => repetitions.filter(({ runnerKind }) => runnerKind === "real");

const escapeMarkup = (text: string) => text.replace(/[&<>"'|`\\]/gu, (char) => `&#${char.charCodeAt(0)};`);
const tableCell = (text: string) => escapeMarkup(text.replace(/[\r\n]/gu, " "));
const percent = (rate: number) => `${rate.toFixed(1)}%`;

/** Synthetic traces exercise generation without contributing to public scores. */
export function renderToolScoreTable(repetitions: readonly ToolRepetition[]): string {
  const real = realRepetitions(repetitions);
  const lines = ["<!-- mcp-tool-scores:start -->", "## Per-tool evaluation", ""];
  if (!real.length) {
    lines.push("No recorded live per-tool evaluation is available.");
  } else {
    const groups = new Map<string, ToolRepetition[]>();
    for (const repetition of real) {
      const id = JSON.stringify([repetition.agent, repetition.model, repetition.agentVersion]);
      const group = groups.get(id) ?? [];
      group.push(repetition);
      groups.set(id, group);
    }
    const metric = ({ mean, min, max }: { mean: number; min: number; max: number }) =>
      `${percent(mean)} (${percent(min)}–${percent(max)})`;
    for (const group of groups.values()) {
      const { agent, model, agentVersion } = group[0]!;
      lines.push(
        `### ${tableCell(agent)} / ${tableCell(model)} (${tableCell(agentVersion)})`,
        "",
        `${group.length} repetitions · ${[...new Set(group.map(({ date }) => tableCell(date)))].join(", ")}`,
        "",
        "| Tool | Called | Valid input | Correct fact |",
        "| --- | ---: | ---: | ---: |",
      );
      const scores = summarizeToolRepetitions(group);
      for (const { tool, called, validInput, correctFact } of scores) {
        lines.push(`| ${tableCell(tool)} | ${metric(called)} | ${metric(validInput)} | ${metric(correctFact)} |`);
      }
      lines.push("");
      for (const { tool, failures } of scores) {
        for (const { id, used } of failures) {
          const actual = used.map(({ name, arguments: args }) => `${name} ${JSON.stringify(args)}`).join(", ");
          lines.push(`- ${tableCell(id)} (${tableCell(tool)}): ${actual ? tableCell(actual) : "No tool call"}`);
        }
      }
      lines.push("");
    }
  }
  return [...lines, "<!-- mcp-tool-scores:end -->"].join("\n");
}

/** Generate a standalone sharing card only from recorded real executions. */
export function renderMcpScorecard(repetitions: readonly ToolRepetition[]): string | null {
  const scores = realRepetitions(repetitions).flatMap(({ scores }) => scores);
  if (!scores.length) return null;
  const headline = percent(100 * scores.filter(({ correctFact }) => correctFact).length / scores.length);
  const tools = new Set(scores.map(({ tool }) => tool)).size;
  const description = `${headline} of ${scores.length} recorded tasks answered correctly with verifiable tool calls across ${tools} tools.`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-labelledby="score-title score-desc">
  <title id="score-title">Ebb MCP tool scorecard</title>
  <desc id="score-desc">${description}</desc>
  <rect width="1200" height="630" fill="#F7F2E8"/>
  <g font-family="system-ui, sans-serif">
    <text x="72" y="160" fill="#26221E" font-size="72" font-weight="700">Ebb MCP tool scorecard</text>
    <path d="M72 225h1056" stroke="#CBCEC1" stroke-width="2"/>
    <text x="72" y="424" fill="#3F6E66" font-size="158" font-weight="700">${headline}</text>
    <text x="72" y="516" fill="#26221E" font-size="36">Correct facts from ${scores.length} real runs across ${tools} tools</text>
  </g>
</svg>
`;
}

/** Refresh both tracked report regions from the same authoritative result file. */
export function writeMcpScorecard(resultsPath: string, reportPaths: readonly string[], cardPath: string): void {
  const results: FullBenchmarkResults = JSON.parse(readFileSync(resultsPath, "utf8"));
  const repeats = results.toolRepetitions ?? [];
  const table = renderToolScoreTable(repeats);
  const region = /<!-- mcp-tool-scores:start -->[\s\S]*?<!-- mcp-tool-scores:end -->/u;
  const reports = reportPaths.map((path) => {
    const source = readFileSync(path, "utf8");
    if (!region.test(source)) throw new Error(`Missing per-tool score region in ${path}`);
    return { path, content: source.replace(region, () => table) };
  });
  const card = renderMcpScorecard(repeats);
  if (!card) throw new Error("Record a real per-tool evaluation before generating the public scorecard.");
  for (const { path, content } of reports) writeFileSync(path, content, "utf8");
  writeFileSync(cardPath, card, "utf8");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url && process.argv[2] === "--mcp-scorecard") {
  const docs = join(__dirname, "../../../docs");
  writeMcpScorecard(defaultResultsPath, [defaultReportPath, join(docs, "agent-evals.md")], join(docs, "assets/mcp-scorecard.svg"));
}
