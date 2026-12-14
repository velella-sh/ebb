import assert from "node:assert/strict";
import test from "node:test";
import { compareHash, runKeys, type Runner } from "../../tools/release/accept.js";

const report = {
  epics: [
    { epic: 1, key: "a", status: "usable" as const, reason: "" },
    { epic: 2, key: "b", status: "usable" as const, reason: "" },
    { epic: 3, key: "c", status: "deferred" as const, reason: "" },
  ],
};
const defs = [
  { key: "a", epic: 1, run: ["pass"] },
  { key: "b", epic: 2, run: ["fail"] },
  { key: "c", epic: 3, run: ["never"] },
];

test("a failing fixture key stops the release and later keys do not run", () => {
  const ran: string[] = [];
  const runner: Runner = (argv, env) => {
    ran.push(`${argv[0]}:${env["EBB_TEST_TARBALL"]}`);
    return { status: argv[0] === "fail" ? 1 : 0, output: "boom" };
  };
  const results = runKeys(report, defs, { EBB_TEST_TARBALL: "t.tgz" }, runner);
  assert.deepEqual(
    results.map((r) => [r.key, r.ok]),
    [
      ["a", true],
      ["b", false],
    ],
  );
  assert.deepEqual(ran, ["pass:t.tgz", "fail:t.tgz"]);
});

test("a usable key without a command fails instead of being skipped", () => {
  const results = runKeys(report, [{ key: "a", epic: 1 }], {}, () => ({ status: 0, output: "" }));
  assert.equal(results[0]?.ok, false);
});

test("tarball hashes must match", () => {
  assert.equal(compareHash("aa", "aa").ok, true);
  assert.equal(compareHash("aa", "bb").ok, false);
});
