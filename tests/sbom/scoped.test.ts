import assert from "node:assert/strict";
import test from "node:test";

import { createEbb } from "../../src/create.js";
import { rulesFor } from "../../src/rules-for.js";
import { enrichSbom } from "../../src/sbom/index.js";

const purl = "pkg:npm/node-sass@9.0.0";
const input = { bomFormat: "CycloneDX", specVersion: "1.6", components: [{ name: "node-sass", purl }] };

test("a scoped SBOM retains the caller's snapshot and never falls back to global lifecycle data", () => {
  const rule = rulesFor(purl).find(({ event }) => event === "end-of-life");
  assert.ok(rule);
  const pin = structuredClone(rule);
  const url = "https://example.test/historical-evidence";
  pin.sources = pin.sources.map((source) => ({ ...source, url }));
  const original = JSON.stringify(pin);
  const ebb = createEbb({ ecosystems: [[pin]] });
  const scoped = enrichSbom(input, undefined, undefined, { ebb });
  assert.equal(scoped.summary.enriched, 1);
  assert.match(JSON.stringify(scoped.document), /https:\/\/example\.test\/historical-evidence/u);
  assert.deepEqual(enrichSbom(input, undefined, undefined, { ebb: createEbb({ ecosystems: [] }) }).document, input);
  assert.equal(JSON.stringify(pin), original);
  assert.doesNotMatch(JSON.stringify(enrichSbom(input).document), /https:\/\/example\.test\/historical-evidence/u);
});

test("a scoped month-precision match keeps evidence without adding an exact milestone", () => {
  const rule = rulesFor(purl).find(({ event }) => event === "end-of-life");
  assert.ok(rule);
  const monthRule = { ...rule, "x-test": { endOfLifeMonth: "2024-07" } };
  const ebb = createEbb({ ecosystems: [[monthRule]] });
  const scoped = enrichSbom(input, undefined, undefined, { ebb });
  assert.equal(scoped.summary.enriched, 1);
  assert.match(JSON.stringify(scoped.document), /ebb:lifecycle:ruleId/u);
  assert.doesNotMatch(JSON.stringify(scoped.document), /cdx:lifecycle:milestone:endOfLife/u);
});
