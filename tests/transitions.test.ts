import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegistryV2Rule } from "../src/registry.js";
import { timeTransition } from "../tools/sources/transitions.js";

test("the scheduled event remains on its deadline day and becomes effective the next day", () => {
  const rule = {
    id: "nodejs.runtime.eol-24",
    deadline: "2028-04-30",
    event: "scheduled-end-of-life",
    severity: "low",
  } as RegistryV2Rule;
  assert.equal(timeTransition(rule, "2028-04-29"), undefined);
  assert.equal(timeTransition(rule, "2028-04-30"), undefined);
  const changed = timeTransition(rule, "2028-05-01");
  assert.deepEqual(changed, { ...rule, event: "end-of-life" });
  assert.equal(timeTransition(changed!, "2028-05-02"), undefined);
});
