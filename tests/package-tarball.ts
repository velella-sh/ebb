import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";

export function packageTarball(repoRoot: string, destination: string): string {
  const candidate = process.env.EBB_TEST_TARBALL;
  if (candidate !== undefined) {
    const file = resolve(candidate);
    assert.ok(
      statSync(file, { throwIfNoEntry: false })?.isFile(),
      "EBB_TEST_TARBALL must name an existing package tarball",
    );
    return file;
  }

  // The test build already generated dist. Avoid rebuilding it in parallel test workers.
  const packStdout = execFileSync(npmCmd, ["pack", "--silent", "--ignore-scripts", "--pack-destination", destination], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
  const name = packStdout.split(/\r?\n/u).filter(Boolean).at(-1);
  assert.ok(name, `expected npm pack output, got: ${packStdout}`);
  return join(destination, name);
}
