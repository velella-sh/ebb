import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBlocks } from "../../tools/docs-examples/inventory.js";
import { validateJson } from "../../tools/docs-examples/validate-json.js";

test("validates marked JSON, reports malformed and unmarked results, and checks JSON syntax", () => {
  const result = '{"schemaVersion":1,"status":"ok","version":"2.88.2","matches":[]}';
  const lines = [
    "<!-- example: output result.v1.schema.json -->",
    "```json",
    result,
    "```",
    "<!-- example: output result.v1.schema.json -->",
    "```json",
    '{"schemaVersion":1,"status":"unknown"}',
    "```",
    "```json",
    result,
    "```",
    "```json",
    "{bad json}",
    "```",
  ];
  const outcomes = validateJson(parseBlocks("fixture.md", lines.join("\n")), process.cwd());
  assert.deepEqual(
    outcomes.map((item) => item.status),
    ["validated", "failed", "failed", "failed"],
  );
  assert.match(outcomes[1]?.detail ?? "", /required property/);
  assert.match(outcomes[2]?.detail ?? "", /Add an example: output result\.v1\.schema\.json marker/);
  assert.equal(outcomes[3]?.block.line, 12);
});
