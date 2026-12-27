import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { quickstartScript, webLinks } from "../../tools/docs-examples/quickstart.js";

test("the published guides fetch the stable address and verify it before reading", () => {
  for (const guide of ["docs/python.md", "docs/go.md"]) {
    const { script, expected } = quickstartScript(readFileSync(guide, "utf8").replaceAll("\r\n", "\n"));
    assert.match(script, /releases\/download\/data-latest/);
    assert.ok(script.indexOf("cosign verify-blob") < script.indexOf("QUICKSTART"), guide);
    assert.match(expected, /^unsupported end-of-support/);
  }
});

test("a guide without an expected output or with an unknown block fails", () => {
  const guide = (block: string) => `\n## Install\n\n## Check a component\n\n${block}\n`;
  assert.throws(() => quickstartScript(guide("```sh\ntrue\n```")), /expected output/);
  assert.throws(() => quickstartScript(guide("```ruby\n1\n```")), /Unsupported/);
  assert.throws(() => quickstartScript("# Guide\n"), /## Install/);
});

test("relative links resolve only against a base URL", () => {
  const markdown = "[a](https://example.com/a) [b](examples/README.md) [c](#top)";
  assert.deepEqual(webLinks(markdown), ["https://example.com/a"]);
  assert.deepEqual(webLinks(markdown, "https://example.com/repo/blob/main/README.md"), [
    "https://example.com/a",
    "https://example.com/repo/blob/main/examples/README.md",
  ]);
});
