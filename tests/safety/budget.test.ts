import assert from "node:assert/strict";
import { test } from "node:test";
import { fitPackageBudget } from "../../tools/safety/budget.js";

test("a candidate over the package cap is carried in stable order and can be retried", async () => {
  const promote = async (ids: readonly string[]) => ({ promoted: [...ids] });
  const errors = async ({ promoted }: Awaited<ReturnType<typeof promote>>) =>
    promoted.length > 1 ? ["Packed size exceeds budget"] : [];
  const first = await fitPackageBudget(["b", "a"], promote, errors);
  assert.deepEqual(first.candidate.promoted, ["a"]);
  assert.deepEqual(first.carried, ["b"]);
  assert.deepEqual(first.reasons, ["Packed size exceeds budget"]);
  const second = await fitPackageBudget(first.carried, promote, errors);
  assert.deepEqual(second.candidate.promoted, ["b"]);
  assert.deepEqual(second.carried, []);
});
