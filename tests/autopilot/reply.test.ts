import assert from "node:assert/strict";
import { test } from "node:test";
import { reply } from "../../tools/autopilot/reply.js";
test("route automatic, owner and claim replies", () => {
  assert.match(reply(["new-product"]), /Automatic/);
  assert.match(reply([], ["registry/npm.json"]), /Automatic/);
  assert.match(reply([], ["src/check.ts"]), /owner/);
  assert.match(reply(["type:task"]), /claim/);
  assert.match(reply(["lane:maintainer", "type:task"]), /owner/);
});
