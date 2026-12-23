import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { test } from "node:test";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

// A shallow clone has no release tags to compare against.
test("compares the working schemas with the last release", { skip: !git("tag", "--list", "v*") }, () => {
  const head = git("rev-parse", "HEAD");
  for (const base of [undefined, head]) {
    const run = spawnSync(process.execPath, ["dist/tools/schema-evolution/check.js"], {
      encoding: "utf8",
      env: { ...process.env, ...(base && { EBB_SCHEMA_PR_BASE: base }) },
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /0 blocking findings/u);
  }
  const extra = spawnSync(process.execPath, ["dist/tools/schema-evolution/check.js", "extra"], { encoding: "utf8" });
  assert.equal(extra.status, 2);
});
