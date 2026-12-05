import assert from "node:assert/strict";
import test from "node:test";
import { type OutreachRequest, refreshRequests } from "../../tools/declared/outreach-status.js";

const issue = {
  project: "example/tool",
  link: "https://github.com/example/tool/issues/5",
  date: "2026-12-05",
  state: "open",
} as const;
const merged = { state: "closed", merged: true, base: { repo: { full_name: "example/tool" } } } as const;

test("closed issues do not imply that a declaration was merged", async () => {
  const requests = await refreshRequests([issue], async (endpoint) => {
    assert.equal(endpoint, "repos/example/tool/issues/5");
    return { state: "closed" };
  });
  assert.equal(requests[0]?.state, "closed");
});

test("verify the recorded upstream declaration pull request independently", async () => {
  const request: OutreachRequest = { ...issue, declarationPullRequest: "https://github.com/example/tool/pull/42" };
  const [result] = await refreshRequests([request], async (endpoint) =>
    endpoint.endsWith("/pulls/42") ? merged : { state: "open" },
  );
  assert.equal(result?.state, "merged");
  await assert.rejects(
    refreshRequests(
      [{ ...request, declarationPullRequest: "https://github.com/elsewhere/tool/pull/42" }],
      async () => merged,
    ),
    /Invalid outreach link/u,
  );
  await assert.rejects(
    refreshRequests([issue, issue], async () => ({ state: "open" })),
    /Repeated outreach/u,
  );
});
