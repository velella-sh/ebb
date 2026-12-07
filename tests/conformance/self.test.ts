import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("the built CLI exercises the Ebb package adapter against every vector", async () => {
  const temp = await mkdtemp(join(tmpdir(), "ebb-conformance-"));
  try {
    const report = join(temp, "result.json");
    const output = execFileSync(
      process.execPath,
      [
        "dist/src/cli.js",
        "conformance",
        "consumer",
        "--report",
        report,
        "--",
        process.execPath,
        "--experimental-strip-types",
        "conformance/adapters/ebb-js.ts",
      ],
      { encoding: "utf8", timeout: 15_000 },
    );
    const result = JSON.parse(await readFile(report, "utf8"));
    assert.equal(result.fail, 0);
    assert.equal(result.skipped, 0);
    assert.equal(result.pass, result.results.length);
    assert.ok(result.pass > 0);
    assert.match(output, /0 failed/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
