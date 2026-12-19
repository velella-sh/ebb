import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("wildcard exports preserve literal replacement characters in filenames", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ebb-export-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, "package");
  mkdirSync(dir);
  const manifest = { name: "example", exports: { "./*": "./*.json" } };
  writeFileSync(join(dir, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(dir, "$&.json"), "{}");
  execFileSync("tar", ["-czf", "example.tgz", "package"], { cwd });
  const { names } = subpathsContract(join(cwd, "example.tgz"));
  assert.deepEqual(names["./$&"], { default: true });
});
