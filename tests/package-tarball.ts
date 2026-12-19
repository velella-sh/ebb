import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join, resolve } from "node:path";

import { packRelease } from "../tools/build/pack-minify.js";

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

  return join(destination, packRelease({ root: repoRoot, destination }).filename);
}
