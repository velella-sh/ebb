import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { type Outcome, withConsumer } from "./consumer.js";
import { inventory, inventorySummary } from "./inventory.js";
import { checkNumbers } from "./numbers.js";
import { runLibrary } from "./run-library.js";
import { installTerminalFixtures, runTerminal } from "./run-terminal.js";
import { validateJson } from "./validate-json.js";

function summarize(outcomes: readonly Outcome[], numberErrors: readonly string[]): string {
  const count = (status: Outcome["status"]) => outcomes.filter((entry) => entry.status === status).length;
  return [
    "### Documentation examples",
    "",
    "| Status | Count |",
    "| --- | ---: |",
    `| Run | ${count("run")} |`,
    `| Validated | ${count("validated")} |`,
    `| Illustrative | ${count("illustrative")} |`,
    `| Skipped (network) | ${count("network")} |`,
    `| Failed | ${count("failed") + numberErrors.length} |`,
  ].join("\n");
}

const { values } = parseArgs({
  options: { readme: { type: "boolean" }, published: { type: "string" }, tarball: { type: "string" } },
});
const root = process.cwd();
const blocks = inventory(root, values.readme);
console.log(inventorySummary(blocks));
const outcomes = withConsumer(
  root,
  values.published,
  (cwd) => {
    installTerminalFixtures(root, cwd);
    return [...runLibrary(blocks, cwd), ...runTerminal(blocks, cwd), ...validateJson(blocks, root)];
  },
  values.tarball ? resolve(values.tarball) : undefined,
);
const numberErrors = checkNumbers(root, values.readme);
const failures = outcomes.filter((entry) => entry.status === "failed");
for (const { block, line, detail } of failures) console.error(`${block.file}:${line ?? block.line}: ${detail}`);
for (const error of numberErrors) console.error(error);
const summary = summarize(outcomes, numberErrors);
console.log(`\n${summary}`);
const jobSummary = process.env.GITHUB_STEP_SUMMARY;
if (jobSummary) appendFileSync(jobSummary, `${summary}\n`);
if (failures.length || numberErrors.length) process.exitCode = 1;
