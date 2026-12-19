import assert from "node:assert/strict";
import { test } from "node:test";
import { duplicate } from "../../tools/autopilot/duplicates.js";
test("only older issues with exact structured identity qualify", () => {
  for (const body of [
    "### Package URL (purl)\n\npkg:npm/foo\n### Event\n\nremoved",
    "Rule ID: foo.bar",
    "Failing workflow signature: CI/check E42",
  ]) {
    assert.equal(
      duplicate(5, body, [
        { number: 6, body },
        { number: 3, body },
        { number: 1, body, pull_request: {} },
        { number: 2, body },
      ]),
      2,
    );
    assert.equal(duplicate(2, body, [{ number: 5, body }]), undefined);
  }
  for (const body of [
    "PURL: pkg:npm/a\nEvent: deprecated",
    "same words",
    "Rule ID: _No response_",
    "Rule ID: a.b\nRule ID: b.c",
  ]) {
    assert.equal(duplicate(2, body, [{ number: 1, body: body.replace("deprecated", "removed") }]), undefined);
  }
});
