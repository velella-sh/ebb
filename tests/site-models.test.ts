import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { RegistryV2 } from "../src/registry.js";
import { modelPages } from "../tools/site-data/models.js";

const { rules } = JSON.parse(readFileSync("registry/ai-models.json", "utf8")) as RegistryV2;
const asOf = "2026-12-20";
const version = "2026.12.19";

test("model directory preserves provider scope, notice precision and successors", () => {
  const pages = modelPages(rules, version, asOf, "0.2.9");
  assert.equal(pages.length, rules.length);
  assert.deepEqual(
    new Set(pages.map((p) => p.key)),
    new Set(["openai-api", "anthropic-api", "gemini-api", "aws-bedrock"]),
  );
  const source = new Map(rules.map((rule) => [rule.id, rule]));
  let last = "";
  for (const page of pages) {
    const rule = source.get(page.ruleId)!;
    assert.equal(page.dataVersion, version);
    assert.equal(page.packageVersion, "0.2.9");
    assert.equal(page.shutdown, rule.deadline);
    assert.equal(page.model, rule.purl.split("/").at(-1));
    if (page.key === "aws-bedrock") assert.equal(page.region, rule.purl.split("/")[2]);
    if (rule.estimated) assert.match(page.summary, /Earliest possible/);
    for (const target of rule.replacements ?? []) assert.ok(page.successors.includes(target.name));
    const date = page.shutdown ?? "undated";
    assert.ok(last <= date);
    last = date;
  }
});

test("announcing a shutdown preserves the model URL and starts the UTC countdown", () => {
  const rule = rules.find((r) => r.event === "deprecated")!;
  const [before] = modelPages([rule], version, asOf);
  assert.equal(before?.shutdown, undefined);
  assert.equal(before?.packageVersion, undefined);
  assert.equal(before?.countdown, "No date announced");
  for (const [deadline, expected] of [
    ["2026-12-19", "1 day ago"],
    [asOf, "Today"],
    ["2026-12-22", "2 days left"],
  ] as const) {
    const [after] = modelPages(
      [
        {
          ...rule,
          id: "changed",
          event: "scheduled-end-of-life",
          deadline,
          "x-model-notice": { announcedAt: "2026-10-01" },
        },
      ],
      version,
      asOf,
    );
    assert.equal(after?.id, before?.id);
    assert.equal(after?.announced, "2026-10-01");
    assert.equal(after?.countdown, expected);
  }
});
