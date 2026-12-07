import assert from "node:assert/strict";
import { test } from "node:test";

import { DATA_DIFF_SCHEMA_VERSION, type DataDiffResult, formatDiffMarkdown, formatDiffText } from "../src/diff.js";

const rule = (id: string, title: string) => ({ id, title, ecosystem: "npm", purl: "pkg:npm/x", event: "deprecated" });

function result(withChanges: boolean): DataDiffResult {
  const summary = withChanges
    ? { totalFrom: 3, totalTo: 3, added: 1, changed: 1, removed: 1, renamed: 1, byEcosystem: {}, byEvent: {} }
    : { totalFrom: 0, totalTo: 0, added: 0, changed: 0, removed: 0, renamed: 0, byEcosystem: {}, byEvent: {} };
  return {
    schemaVersion: DATA_DIFF_SCHEMA_VERSION,
    from: { description: "a" },
    to: { description: "b" },
    summary,
    added: withChanges ? [rule("add", "Added rule")] : [],
    changed: withChanges
      ? [
          {
            ...rule("chg", "Changed rule"),
            changes: [
              { field: "deadline", from: "2020", to: "2021", description: "moved a year" },
              { field: "severity", from: "low", to: "high" },
            ],
          },
        ]
      : [],
    removed: withChanges ? [rule("rem", "Removed rule")] : [],
    renamed: withChanges
      ? [{ fromId: "old", toId: "new", ecosystem: "npm", purl: "pkg:npm/x", changes: [], toRule: rule("new", "New") }]
      : [],
  } as never;
}

test("markdown and text formatters render renamed, removed and changed sections", () => {
  const md = formatDiffMarkdown(result(true));
  assert.match(md, /### Renamed Rules \(1\)/);
  assert.match(md, /`old` → `new` \(npm\): \*\*New\*\*/);
  assert.match(md, /### Removed Rules \(1\)/);
  assert.match(md, /\*\*severity\*\*: low → high/);
  assert.match(md, /moved a year/);

  const text = formatDiffText(result(true), { color: false });
  assert.match(text, /Renamed \(1\):/);
  assert.match(text, /old → new \(npm\)/);
  assert.match(text, /Removed \(1\):/);
  assert.match(text, /- rem \(npm\)/);
  assert.match(text, /severity: low → high/);
});

test("formatters report empty diffs", () => {
  assert.match(formatDiffMarkdown(result(false)), /No changes between versions\./);
  assert.match(formatDiffText(result(false), { color: false }), /No changes between versions\./);
});
