import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { withConsumer } from "../../tools/docs-examples/consumer.js";
import { parseBlocks } from "../../tools/docs-examples/inventory.js";
import { installTerminalFixtures, runTerminal, terminalCommands } from "../../tools/docs-examples/run-terminal.js";

test("extracts prompted CLI commands, escaped colons, continued arguments, and expected output", () => {
  const source = [
    "<!-- example: exit 1 -->",
    ":::terminal",
    "$ npx -y @velella/ebb check pkg\\:npm/request@2.88.2 \\",
    "  --format text",
    "✖ pkg\\:npm/request@2.88.2: deprecated",
    ":::",
  ];
  const block = parseBlocks("fixture.md", source.join("\n"))[0]!;
  assert.deepEqual(terminalCommands(block), [
    {
      line: 3,
      exit: 1,
      prefix: "",
      args: ["check", "pkg:npm/request@2.88.2", "--format", "text"],
      firstOutput: "✖ pkg:npm/request@2.88.2: deprecated",
    },
  ]);
});

test("runs a packed CLI command, compares shown output and skips annotated network calls", () => {
  const blocks = parseBlocks(
    "fixture.md",
    [
      "<!-- example: exit 1 -->",
      ":::terminal",
      "$ ebb check pkg:npm/request@2.88.2",
      "✖ pkg:npm/request@2.88.2: deprecated",
      ":::",
      "<!-- example: network downloads the release index -->",
      "```bash",
      "ebb update --check",
      "```",
      "```bash",
      "ebb update --check",
      "```",
      ":::terminal",
      "$ ebb replacement pkg:npm/request@2.88.2",
      "Stale replacement",
      ":::",
    ].join("\n"),
  );
  const outcomes = withConsumer(process.cwd(), undefined, (cwd) => runTerminal(blocks, cwd));
  assert.deepEqual(
    outcomes.map((item) => item.status),
    ["run", "network", "failed", "failed"],
  );
  assert.match(outcomes[2]?.detail ?? "", /require network access/);
  assert.match(outcomes[3]?.detail ?? "", /Expected first output line/);
});

test("the producer example uses the document linked in the guide", (t) => {
  const guide = readFileSync("docs/conformance.md", "utf8");
  const source = guide.match(
    /https:\/\/raw\.githubusercontent\.com\/velella-sh\/ebb\/v[\d.]+\/(registry\/[a-z0-9-]+\.json)\)/u,
  )?.[1];
  assert.ok(source, "link a versioned registry document");
  const cwd = mkdtempSync(join(tmpdir(), "ebb-producer-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  installTerminalFixtures(process.cwd(), cwd);
  assert.deepEqual(readFileSync(join(cwd, "registry.json")), readFileSync(source));
});
