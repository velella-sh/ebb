import assert from "node:assert/strict";
import { test } from "node:test";
import { updateBranch } from "../../tools/autopilot/update-branch.js";
test("only green, behind, conflict-free, editable auto-merge branches advance", async () => {
  const pr = {
    base: { ref: "main", repo: { id: 1 } },
    head: { sha: "verified", repo: { id: 2 } },
    auto_merge: {},
    draft: false,
    mergeable: true,
    maintainer_can_modify: true,
    state: "open",
  };
  const reject = async () => assert.fail("unexpected write");
  for (const patch of [
    { draft: true },
    { auto_merge: null },
    { maintainer_can_modify: false },
    { mergeable: false },
    { mergeable: null },
    { state: "closed" },
  ])
    assert.equal(await updateBranch({ ...pr, ...patch }, 1, "SUCCESS", reject), false);
  assert.equal(await updateBranch(pr, 0, "SUCCESS", reject), false);
  assert.equal(await updateBranch(pr, 1, "PENDING", reject), false);
  let behind = 1;
  await updateBranch(pr, behind, "SUCCESS", async (sha) => {
    assert.equal(sha, pr.head.sha);
    behind = 0;
  });
  assert.equal(behind, 0);
});
