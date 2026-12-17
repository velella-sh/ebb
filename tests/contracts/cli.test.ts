import assert from "node:assert/strict";
import { test } from "node:test";
import { commandOptions } from "../../src/cli/context.js";
import { cliContract } from "../../tools/contracts/cli.js";
import { readSnapshot } from "../../tools/contracts/snapshots.js";

test("CLI parser and dispatch match the committed contract", () => {
  assert.deepEqual(cliContract(), readSnapshot("cli"), "Run npm run contracts to regenerate snapshots");
});

test("renaming a parser flag changes the contract", () => {
  const { quiet, ...flags } = commandOptions;
  assert.notDeepEqual(cliContract({ ...flags, silent: quiet }), readSnapshot("cli"));
});
