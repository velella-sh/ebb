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

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("an updated fixture branch fast-forwards into main", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ebb-auto-merge-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=fixture@example.org",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH } },
    ).trim();
  try {
    git("init", "-q", "-b", "main");
    git("commit", "--allow-empty", "-m", "base");
    git("switch", "-qc", "topic");
    git("commit", "--allow-empty", "-m", "topic");
    const sha = git("rev-parse", "HEAD");
    git("switch", "-q", "main");
    git("commit", "--allow-empty", "-m", "main advanced");
    const repo = { id: 1 };
    const pr = {
      base: { ref: "main", repo },
      head: { sha, repo },
      auto_merge: {},
      draft: false,
      mergeable: true,
      maintainer_can_modify: false,
      state: "open",
    };
    await updateBranch(pr, Number(git("rev-list", "--count", "topic..main")), "SUCCESS", async (expected) => {
      git("switch", "-q", "topic");
      assert.equal(git("rev-parse", "HEAD"), expected);
      git("merge", "--no-edit", "main");
    });
    git("switch", "-q", "main");
    git("merge", "--ff-only", "topic");
    assert.equal(git("rev-parse", "main"), git("rev-parse", "topic"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
