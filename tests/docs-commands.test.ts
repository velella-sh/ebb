import assert from "node:assert/strict";
import { test } from "node:test";
import { withConsumer } from "../tools/docs-examples/consumer.js";
import { inventory } from "../tools/docs-examples/inventory.js";
import { installTerminalFixtures, runTerminal } from "../tools/docs-examples/run-terminal.js";

test("runs documented Ebb commands against the packed CLI", { timeout: 120_000 }, () => {
  const root = process.cwd();
  const outcomes = withConsumer(root, undefined, (cwd) => {
    installTerminalFixtures(root, cwd);
    return runTerminal(inventory(root), cwd);
  });
  const errors = outcomes
    .filter((entry) => entry.status === "failed")
    .map(({ block, line, detail }) => `${block.file}:${line ?? block.line}: ${detail}`);
  assert.ok(outcomes.filter((entry) => entry.status === "run").length >= 10);
  assert.deepEqual(errors, [], errors.join("\n"));
});
