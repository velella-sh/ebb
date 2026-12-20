import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { RegistryV2 } from "../src/registry.js";
import { versionPickerPage } from "../tools/site-data/version-picker.js";

const product = { name: "Node.js", slug: "nodejs-nodejs", purl: "pkg:github/nodejs/node" };
const { rules } = JSON.parse(readFileSync("registry/nodejs.json", "utf8")) as RegistryV2;
const pair = rules.filter(({ id }) => ["nodejs.runtime.eol-22", "nodejs.runtime.eol-24"].includes(id));

test("picker joins dated history and preserves vendor LTS and the signed data date", () => {
  const page = versionPickerPage(product, pair, "2026.12.19", "2026-12-20");
  assert.ok(page);
  assert.equal(page.dataVersion, "2026.12.19");
  assert.equal(page.asOf, "2026-12-20");
  assert.equal(page.recommendation?.lineId, "24.x");
  assert.match(page.table, /22.x \| Alternative \| 22\.\d+\.\d+ \| Yes \| 2027-04-30/);
  assert.ok(page.summary.includes(page.reason));
});

test("picker retains a near-term non-recommendation and drops the page on the first deadline", () => {
  const short = pair.map((rule) => ({ ...rule, deadline: rule.id.endsWith("22") ? "2027-01-01" : "2027-02-01" }));
  const page = versionPickerPage(product, short, "2026.12.19", "2026-12-20");
  assert.equal(page?.recommendation, null);
  assert.match(page.reason, /within 180 days/);
  assert.equal(versionPickerPage(product, short, "2026.12.19", "2027-01-01"), undefined);
});
