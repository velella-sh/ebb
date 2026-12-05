import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { lookup, runLookup } from "./lookup.js";

for (const fixture of ["nvm", "pyenv", "docker", "github-actions"] as const) {
  test(`Renovate preset matches the ${fixture} golden lookup`, { skip: !runLookup }, async () => {
    const actual = await lookup(fixture);
    const expected = await readFile(`tests/renovate/golden/${fixture}.json`, "utf8");
    assert.equal(`${JSON.stringify(actual, null, 2)}\n`, expected);
  });
}

test("Renovate proposes no Node update when the built feed is emptied", { skip: !runLookup }, async () => {
  const result = await lookup("nvm", undefined, true);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0]?.proposed, []);
});
