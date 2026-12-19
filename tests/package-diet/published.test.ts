import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PackResult } from "../../tools/build/pack-minify.js";
import { packageBudgetErrors } from "../../tools/bench/size.js";
import { packagedRegistries, readSizeBudget, registryPackageBudgets } from "../../tools/bench/size-budget.js";
import { packageTarball } from "../package-tarball.js";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";

test("the exact release tarball fits both npm package size budgets", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "ebb-package-budget-"));
  try {
    const tarball = packageTarball(process.cwd(), directory);
    const output = execFileSync(npm, ["pack", "--dry-run", "--offline", "--ignore-scripts", "--json", tarball], {
      cwd: directory,
      encoding: "utf8",
    });
    const [{ size, unpackedSize, entryCount, files }] = JSON.parse(output) as [PackResult];
    const budgets = registryPackageBudgets(readSizeBudget(), packagedRegistries(files));
    assert.deepEqual(budgets.ruleErrors, []);

    assert.ok(
      [size, unpackedSize, entryCount, budgets.packed, budgets.unpacked].every((n) => Number.isSafeInteger(n) && n > 0),
    );
    assert.equal(size, statSync(tarball).size);
    assert.deepEqual(packageBudgetErrors({ size, unpackedSize }, budgets), []);
    t.diagnostic(
      `Package size: ${size} / ${budgets.packed} bytes packed, ${unpackedSize} / ${budgets.unpacked} bytes unpacked, ${entryCount} files`,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
