import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { exampleConfig, lookup, runLookup, validateConfig } from "./lookup.js";

test("the upstream Markdown example matches the Node fixture's preset golden", { skip: !runLookup }, async () => {
  const config = await exampleConfig();
  await validateConfig(config);
  const result = await lookup("nvm", config);
  const golden = await readFile("tests/renovate/golden/nvm.json", "utf8");
  assert.equal(`${JSON.stringify(result, null, 2)}\n`, golden);
});
