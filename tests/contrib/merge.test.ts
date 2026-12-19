import assert from "node:assert/strict";
import { test } from "node:test";
import { ready } from "../../tools/contrib/merge.js";
test("missing, pending and failed checks block merging", () => {
  const checks = [
    "check (node 24)",
    "Registry gates",
    "Registry accuracy",
    "Registry canary",
    "Schema compatibility",
  ].map((name) => ({ name, bucket: "pass" }));
  assert.ok(ready(checks));
  assert.ok(!ready(checks.slice(1)));
  for (const bucket of ["pending", "fail", "cancel"]) assert.ok(!ready([...checks, { name: "extra", bucket }]));
});
