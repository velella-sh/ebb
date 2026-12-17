import assert from "node:assert/strict";
import { test } from "node:test";
import { readSnapshot } from "../../tools/contracts/snapshots.js";
import { subpathsContract } from "../../tools/contracts/subpaths.js";

test("the packed package's subpath and runtime export names match the committed contract", () => {
  const expected = readSnapshot("subpaths");
  const contract = subpathsContract(process.env.EBB_TEST_TARBALL);
  assert.deepEqual(contract, expected, "Run npm run contracts to regenerate snapshots");
  const { "./browser": browser, ...names } = contract.names;
  assert.ok(browser);
  assert.notDeepEqual({ ...contract, names }, expected, "a missing subpath must differ");
  const { check, ...root } = contract.names["."]!;
  assert.ok(check);
  assert.notDeepEqual(
    { ...contract, names: { ...contract.names, ".": root } },
    expected,
    "a missing export must differ",
  );
});
