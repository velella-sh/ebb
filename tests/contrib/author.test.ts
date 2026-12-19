import assert from "node:assert/strict";
import { test } from "node:test";
import { remaining, week } from "../../tools/contrib/author.js";
test("rolling allowance carries excess, isolates accounts and penalizes rollback or disagreement", () => {
  const merged = [{ sha: "x", at: 1, author: 42, ids: ["a", "b", "c", "d", "e"] }];
  const reverted = new Map<string, number>();
  const left = (author: number, now: number, failed: string[] = []) =>
    remaining(author, now, { merged, reverted }, new Set(failed));
  assert.equal(left(43, 2), 5);
  assert.equal(left(42, 2), 0);
  assert.equal(left(42, week + 1), 5);
  assert.equal(left(42, week + 1, ["b"]), 1);
  reverted.set("x", 3);
  assert.equal(left(42, week + 1), 1);
});
