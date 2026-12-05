import assert from "node:assert/strict";
import { test } from "node:test";

import checkSecondSource from "../../tools/rule-checks/second-source.js";

const file = "registry/test.json";
const rule = { id: "sample", sources: [{ url: "https://vendor.example/schedule" }] };
const two = { ...rule, sources: [...rule.sources, { url: "https://vendor.example/announcement" }] };
const singleSource = { reason: "sole-publisher", note: "The vendor only publishes this date in its schedule." };

test("new rules need independent evidence or a valid reason", () => {
  assert.deepEqual(checkSecondSource({ file, rule: two, before: undefined }), {});
  assert.deepEqual(checkSecondSource({ file, rule: { ...rule, singleSource }, before: undefined }), {});
  assert.equal(checkSecondSource({ file, rule, before: undefined }).issues?.length, 1);
});

test("an existing rule warns only when changed", () => {
  assert.deepEqual(checkSecondSource({ file, rule: structuredClone(rule), before: rule }), {});
  assert.equal(checkSecondSource({ file, rule: { ...rule, title: "updated" }, before: rule }).warnings?.length, 1);
});

test("an exception and two independent sources conflict", () => {
  assert.equal(
    checkSecondSource({ file, rule: { ...two, singleSource }, before: undefined }).issues?.[0]?.message,
    "singleSource conflicts with two independent official sources",
  );
});
