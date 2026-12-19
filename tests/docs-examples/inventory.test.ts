import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inventorySummary, markdownFiles, parseBlocks } from "../../tools/docs-examples/inventory.js";

test("inventories fenced and terminal examples with source lines, kinds, and markers", () => {
  const blocks = parseBlocks(
    "fixture.md",
    [
      "<!-- example: illustrative historical API -->",
      "```ts",
      "const value: number = 1;",
      "```",
      ":::terminal",
      "$ ebb --help",
      "Usage: ebb",
      ":::",
      "<!-- example: output result.v1.schema.json -->",
      "~~~json",
      "{}",
      "~~~~",
      "````yaml",
      "jobs:",
      "```",
      "````",
      "```",
      "text",
      "```",
      "<!-- example: network downloads the index -->",
      "```bash",
      "ebb update --check",
      "```",
    ].join("\n"),
  );
  assert.deepEqual(
    blocks.map(({ line, language, kind, marker }) => [line, language, kind, marker]),
    [
      [2, "ts", "library code", { type: "illustrative", detail: "historical API" }],
      [5, "terminal", "shell command", undefined],
      [10, "json", "JSON output", { type: "output", detail: "result.v1.schema.json" }],
      [13, "yaml", "workflow YAML", undefined],
      [17, "", "other", undefined],
      [21, "bash", "shell command", { type: "network", detail: "downloads the index" }],
    ],
  );
  assert.match(inventorySummary(blocks), /5 fenced blocks and 1 terminal block/);
});

test("example discovery ignores cached Mizzen copies of old guides", (t) => {
  const root = mkdtempSync(join(tmpdir(), "ebb-docs-examples-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(join(root, "docs/.mizzen/cache"), { recursive: true });
  writeFileSync(join(root, "docs/.mizzen/cache/old.md"), "# Old");
  writeFileSync(join(root, "docs/current.md"), "# Current");
  assert.deepEqual(markdownFiles(root), [join("docs", "current.md")]);
});
