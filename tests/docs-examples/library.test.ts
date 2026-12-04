import assert from "node:assert/strict";
import { test } from "node:test";
import { withConsumer } from "../../tools/docs-examples/consumer.js";
import { parseBlocks } from "../../tools/docs-examples/inventory.js";
import { runLibrary } from "../../tools/docs-examples/run-library.js";

test("runs isolated JavaScript and TypeScript examples from the installed tarball and locates errors", () => {
  const blocks = parseBlocks(
    "fixture.md",
    [
      "```ts",
      'import { check } from "@velella/ebb";',
      'const version: string = "2.88.2";',
      'if (check("pkg:npm/request", version).status !== "deprecated") throw new Error("unexpected status");',
      "```",
      "```js",
      'throw new Error("missing example value");',
      "```",
      "<!-- example: illustrative excerpt depends on an external file -->",
      "```js",
      "missingValue();",
      "```",
    ].join("\n"),
  );
  const outcomes = withConsumer(process.cwd(), undefined, (cwd) => runLibrary(blocks, cwd));
  assert.deepEqual(
    outcomes.map((item) => item.status),
    ["run", "failed", "illustrative"],
  );
  assert.equal(outcomes[1]?.block.line, 6);
  assert.match(outcomes[1]?.detail ?? "", /missing example value/);
});
