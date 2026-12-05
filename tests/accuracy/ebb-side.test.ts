import { strict as assert } from "node:assert";
import { test } from "node:test";
import { configureActiveData } from "../../src/data-source.js";
import { type Mapping, ebbDates } from "../../tools/accuracy/ebb-side.js";
import type { Cycle } from "../../tools/accuracy/fetch.js";

test("reads only matching runtime rules with single-line or grouped line deadlines", () => {
  configureActiveData({ pinnedVersion: "bundled" });
  const mapping: Mapping = {
    purl: "pkg:generic/python",
    fields: { eol: ["end-of-life", "scheduled-end-of-life"] },
    reason: "Python EOL ends security maintenance.",
    policy: "https://devguide.python.org/versions/",
  };
  const makeCycle = (name: string): Cycle => ({
    name,
    dates: { eol: null, support: null, extendedSupport: null },
    latest: null,
    released: null,
  });
  const specific = ebbDates(mapping, makeCycle("3.11"), "eol", "3.11.9");
  assert.deepEqual(
    specific.map(({ date }) => date),
    ["2027-10"],
  );
  assert.ok(specific[0]?.ruleId && specific[0].sources.length);
  assert.ok(ebbDates(mapping, makeCycle("3.8"), "eol").some(({ date }) => date === "2024-10-07"));
  assert.deepEqual(ebbDates(mapping, makeCycle("3.20"), "eol"), []);
  assert.deepEqual(ebbDates(mapping, makeCycle("3.11"), "extendedSupport"), []);
  const nodeMapping = { ...mapping, purl: "pkg:generic/nodejs" };
  assert.deepEqual(
    ebbDates(nodeMapping, makeCycle("15"), "eol").map(({ date }) => date),
    ["2021-06-01"],
  );
  assert.deepEqual(ebbDates(nodeMapping, makeCycle("0.6"), "eol"), []);
});
