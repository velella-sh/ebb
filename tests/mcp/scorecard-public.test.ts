import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderMcpScorecard, renderToolScoreTable } from "../../evals/agents/report.js";
import type { FullBenchmarkResults } from "../../evals/agents/run.js";

test("the public MCP scorecard table and SVG match the deployed revision's recorded results", {
  skip: process.env.EBB_TEST_MCP_SCORECARD_PUBLIC !== "1",
}, async () => {
  const results: FullBenchmarkResults = JSON.parse(readFileSync("evals/agents/results.json", "utf8"));
  const repetitions = results.toolRepetitions ?? [];
  const card = renderMcpScorecard(repetitions);
  assert.ok(card, "Expected real recorded results in the deployed revision");
  const docs = readFileSync("docs/agent-evals.md", "utf8");
  assert.ok(docs.includes(renderToolScoreTable(repetitions)), "Tracked table does not match the recorded results");

  const [page, svg] = await Promise.all(
    ["/ebb/agent-evals/", "/ebb/assets/mcp-scorecard.svg"].map(async (path) => {
      const response = await fetch(new URL(path, "https://velella.sh"), { signal: AbortSignal.timeout(30_000) });
      assert.ok(response.ok, `${response.status} for ${path}`);
      return response.text();
    }),
  );
  assert.equal(svg, card, "Published scorecard differs from the generated SVG");
  assert.ok(page);
  const section = page.split('id="per-tool-evaluation"')[1]?.split('id="methodology"')[0];
  assert.ok(section, "Published per-tool score section is missing");
  const rows = [...section.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gu)].flatMap(([, row]) => {
    const cells = [...row!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gu)].map(([, cell]) => cell);
    return cells.length ? [cells] : [];
  });
  const expected = renderToolScoreTable(repetitions)
    .split("\n")
    .filter((line) => /^\| [a-z][a-z_]+ \| \d/u.test(line))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );
  assert.deepEqual(rows, expected);
});
