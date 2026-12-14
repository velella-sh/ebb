import assert from "node:assert/strict";
import test from "node:test";
import { classify, maxReruns, planRerun, rerunIfTransient } from "../../tools/pipeline/rerun.js";

const network = {
  name: "draft (go-1)",
  step: "Draft rules from the source",
  message: "ImporterError: fetch failed ECONNRESET",
};
const gate = { name: "gates (go-1)", step: "Run the evidence gates", message: "fetch failed ECONNRESET in gate 3" };

test("a fixture network failure is rerun and a fixture gate failure is not", async () => {
  const calls: string[] = [];
  const client = (jobs: (typeof network)[]) => ({
    failedJobs: async () => jobs,
    rerunFailedJobs: async (id: number) => void calls.push(`rerun ${id}`),
    sleep: async (ms: number) => void calls.push(`sleep ${ms}`),
  });
  assert.equal((await rerunIfTransient(client([network]), 10, 1)).rerun, true);
  assert.deepEqual(calls, ["sleep 300000", "rerun 10"]);
  calls.length = 0;
  const plan = await rerunIfTransient(client([gate]), 11, 1);
  assert.deepEqual([plan.rerun, calls], [false, []]);
});

test("each transient signature is recognised", () => {
  for (const [message, reason] of [
    ["getaddrinfo EAI_AGAIN example.org", "network error"],
    ["https://x.org returned HTTP 429", "source rate limit"],
    ["error: 503 Service Unavailable", "source server error"],
    ["The runner has received a shutdown signal.", "runner failure"],
  ] as const)
    assert.deepEqual(classify({ name: "draft (x)", step: "Draft", message }), { transient: true, reason });
  assert.equal(classify({ name: "draft (x)", step: "Draft", message: "TypeError: x is undefined" }).transient, false);
  assert.equal(classify({ name: "test", step: "npm test", message: "HTTP 503" }).transient, false);
});

test("reruns are capped at two", () => {
  assert.equal(planRerun([network], 1).rerun, true);
  assert.equal(planRerun([network], 2).rerun, true);
  assert.equal(planRerun([network], 2).delayMs, 600_000);
  const stopped = planRerun([network], maxReruns + 1);
  assert.deepEqual([stopped.rerun, stopped.reason], [false, "already rerun 2 times"]);
  assert.equal(planRerun([], 1).rerun, false);
  assert.equal(planRerun([network, { ...network, message: "unknown" }], 1).rerun, false);
});
