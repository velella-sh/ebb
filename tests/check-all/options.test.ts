import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { check, checkAll } from "../../src/index.js";

const asOf = "2026-04-01";
const items = [
  { purl: "pkg:github/nodejs/node", version: "22.0.0" },
  { purl: "pkg:npm/request", version: "2.88.2" },
  { purl: "pkg:npm/request", version: "2.88.2" },
];

test("checkAll and ebb check-all share one UTC reference day for every item", () => {
  const batch = checkAll(items, { asOf });
  assert.deepEqual(
    batch.results,
    items.map(({ purl, version }) => check(purl, version, { asOf })),
  );
  assert.deepEqual(checkAll(items.values(), { asOf }), batch);
  assert.deepEqual(checkAll(items, {}), checkAll(items));

  const cli = spawnSync(process.execPath, ["dist/src/cli.js", "check-all", "--as-of", asOf, "--format", "json"], {
    input: JSON.stringify(items.map(({ purl, version }) => `${purl}@${version}`)),
    encoding: "utf8",
    env: { ...process.env, EBB_ACTION_CONTEXT: "" },
  });
  assert.equal(cli.status, 1, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), batch);
});

test("an invalid batch reference day gives the same invalid-date entries for repeated components", () => {
  const invalid = checkAll(items, { asOf: "2026-02-29" });
  assert.deepEqual(
    invalid.results.map((entry) => entry.status === "error" && entry.code),
    ["invalid-date", "invalid-date", "invalid-date"],
  );
  assert.equal(invalid.summary.errors, items.length);
});
