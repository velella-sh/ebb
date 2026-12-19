import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { measureHttpRun } from "../../tools/importers/kit/metrics.js";
import { toolWorkspace } from "../tool-workspace.js";

test("HTTP metrics retain attempted requests on failure and reset on the next run", async (t) => {
  const { cwd, read } = toolWorkspace(t);
  const path = join(cwd, "run.json");
  await assert.rejects(
    measureHttpRun(path, ["go-2"], "ranked", async (request) => {
      request!();
      request!();
      throw Error("interrupted");
    }),
    /interrupted/,
  );
  const first = JSON.parse(read("run.json"));
  assert.equal(first.requests, 2);
  assert.equal(first.failed, true);
  assert.equal(first.selection, "ranked");
  assert.equal(await measureHttpRun(path, ["go-2"], undefined, async () => 42), 42);
  const next = JSON.parse(read("run.json"));
  assert.equal(next.failed, false);
  assert.equal(next.requests, 0);
  assert.equal(next.selection, null);
});
