import assert from "node:assert/strict";
import { test } from "node:test";
import { readMethod } from "../../evals/cutoff/method.js";
import { estimateMonthlyCost, readSnapshots, recordMonth } from "../../evals/cutoff/monthly-record.js";
import { readQuestions } from "../../evals/cutoff/questions.js";

test("the complete monthly estimate must fit an explicitly approved cap before calling either provider", async () => {
  const [method, control, snapshots] = await Promise.all([
    readMethod(),
    readQuestions("evals/cutoff/questions.json"),
    readSnapshots(),
  ]);
  const sets = { control, monthly: { ...control, asOf: "2027-01-01" } };
  const estimate = estimateMonthlyCost(method, Object.values(sets), snapshots);
  assert(estimate > 0);
  const options = {
    out: "unused",
    date: "2027-01-02",
    keys: { openai: "fixture", anthropic: "fixture" },
    fetch: async () => assert.fail("over-budget test made a request"),
  };
  await assert.rejects(recordMonth({ ...method, monthlySpendCapUsd: null }, sets, snapshots, options), /approved cap/u);
  await assert.rejects(
    recordMonth({ ...method, monthlySpendCapUsd: estimate / 2 }, sets, snapshots, options),
    /approved cap/u,
  );
  await assert.rejects(
    recordMonth({ ...method, monthlySpendCapUsd: estimate }, sets, snapshots, {
      ...options,
      keys: { openai: "fixture", anthropic: "" },
    }),
    /Both cutoff provider keys/u,
  );
});
