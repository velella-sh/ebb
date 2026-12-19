import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { formLabels, pathLabels } from "../../tools/autopilot/label.js";
test("paths and every issue template select documented labels", () => {
  const docs = readFileSync("docs/LABELS.md", "utf8");
  const paths = pathLabels([
    "cases/go.json",
    "registry/go.json",
    "src/check.ts",
    "src/vers/index.ts",
    "docs/API.md",
    ".github/workflows/ci.yml",
    "skills/a",
    "action/index.ts",
  ]);
  assert.deepEqual(paths, [
    "area:data",
    "area:core",
    "area:standards",
    "area:docs",
    "area:release",
    "area:agent",
    "area:integration",
  ]);
  for (const [name, expected] of Object.entries({
    "new-product": ["new-product", "area:data"],
    "rule-correction": ["area:data", "type:task"],
    "declared-lifecycle": ["area:data"],
    "spec-change": ["spec", "area:standards"],
    epic: ["type:epic"],
    task: ["type:task"],
  })) {
    const form = parse(readFileSync(".github/ISSUE_TEMPLATE/" + name + ".yml", "utf8"));
    const body = form.body
      .map((field: { attributes: { label: string } }) => "### " + field.attributes.label)
      .join("\n\n");
    assert.deepEqual(formLabels(body, form.labels), expected);
    for (const label of [...paths, ...expected]) assert.ok(docs.includes("`" + label + "`"), label);
  }
  assert.deepEqual(formLabels("arbitrary prose", []), []);
});
