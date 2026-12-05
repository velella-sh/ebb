import assert from "node:assert/strict";
import test from "node:test";
import { refreshOutreach } from "../../tools/declared/outreach-status.js";

test("refreshes recorded issue and pull request replies, retaining already merged requests", () => {
  const at = "2026-12-05";
  const rows = [
    { project: "example/closed", url: "https://github.com/example/closed/issues/7", date: at, state: "open" },
    { project: "example/accepted", url: "https://github.com/example/accepted/pull/12", date: at, state: "open" },
    { project: "example/declined", url: "https://github.com/example/declined/pull/2", date: at, state: "open" },
    { project: "example/reopened", url: "https://github.com/example/reopened/issues/9", date: at, state: "closed" },
    { project: "example/earlier", url: "https://github.com/example/earlier/pull/5", date: at, state: "merged" },
  ];
  const responses = new Map([
    ["repos/example/closed/issues/7", { state: "closed" }],
    ["repos/example/accepted/pulls/12", { state: "closed", merged: true }],
    ["repos/example/declined/pulls/2", { state: "closed", merged: false }],
    ["repos/example/reopened/issues/9", { state: "open" }],
  ]);
  assert.deepEqual(
    refreshOutreach(rows, (endpoint) => responses.get(endpoint)),
    rows.map((row, i) => ({ ...row, state: ["closed", "merged", "closed", "open", "merged"][i] })),
  );
});

test("rejects foreign links, duplicates, and incomplete GitHub replies", () => {
  const valid = {
    project: "example/project",
    url: "https://github.com/example/project/pull/5",
    date: "2026-12-05",
    state: "open",
  };
  const noLookup = () => assert.fail("ledger validation must fail before any lookup");
  assert.throws(() => refreshOutreach([{ ...valid, url: "https://elsewhere.test/example/project/pull/5" }], noLookup));
  assert.throws(() => refreshOutreach([valid, { ...valid, project: "EXAMPLE/PROJECT" }], noLookup), /more than once/u);
  assert.throws(() => refreshOutreach([valid], () => ({ state: "closed" })), /Unexpected GitHub state/u);
  assert.deepEqual(refreshOutreach([], noLookup), []);
});
