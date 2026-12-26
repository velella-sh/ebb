import assert from "node:assert/strict";
import test from "node:test";
import { gemScheme } from "../src/vers/gem.js";
import { pep440Matches } from "../src/vers/pep440.js";

test("long whitespace runs do not make version parsing quadratic", () => {
  const pad = " ".repeat(200_000);
  const started = performance.now();
  assert.throws(() => gemScheme.compare(`${pad}x`, "1"));
  assert.throws(() => pep440Matches("1.0", `<!${pad}x${pad}x`));
  assert.equal(gemScheme.compare(" 1.0 ", "1"), 0);
  assert.equal(pep440Matches("1.0", " >= 1.0 "), true);
  assert.ok(performance.now() - started < 1000);
});
