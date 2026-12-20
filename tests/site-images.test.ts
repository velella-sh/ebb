import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createEbb } from "../src/create.js";
import { baseImageOf } from "../src/image-variants.js";
import type { RegistryV2 } from "../src/registry.js";
import { imagePages } from "../tools/site-data/images.js";

const rules = ["nodejs", "python", "container"].flatMap(
  (name) => (JSON.parse(readFileSync(`registry/${name}.json`, "utf8")) as RegistryV2).rules,
);

test("official line tags retain literal image verdicts and independent runtime and OS deadlines", () => {
  const asOf = "2026-12-20";
  const pages = imagePages(rules, "2026.12.19", asOf);
  const { check } = createEbb({ ecosystems: [rules] });
  assert.deepEqual(
    pages.map((p) => p.title),
    ["node:22", "node:24", "node:26", "python:3.11", "python:3.12", "python:3.13"],
  );
  for (const page of pages) {
    assert.equal(page.status, check(page.purl, page.tag, { asOf }).status);
    const base = baseImageOf(page.purl, page.tag);
    assert.ok(base.status === "known");
    assert.ok(page.evidence.includes(base.source.commit));
    assert.ok(page.base.includes(base.version));
  }
  assert.equal(pages[0]?.baseEnd, "2028-06-30");
  assert.equal(pages[4]?.runtimeEnd, "2028-10-31");
  assert.equal(pages[0]?.successor, "[node:24](../node-24/)");
  assert.equal(imagePages(rules, "2026.12.19", "2028-05-01")[0]?.successor, "[node:26](../node-26/)");
});
