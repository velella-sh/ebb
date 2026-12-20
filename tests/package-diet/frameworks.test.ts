import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { packageTarball } from "../package-tarball.js";

const root = resolve(".");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

test("the installed library and ebb check agree on every covered framework package and line", () => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-frameworks-"));
  try {
    const tarball = packageTarball(root, temp);
    writeFileSync(join(temp, "package.json"), '{"name":"ebb-framework-consumer","private":true,"type":"module"}\n');
    const cwd = { cwd: temp, encoding: "utf8" } as const;
    execFileSync(npm, ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], cwd);
    copyFileSync(join(root, "metrics/coverage/frameworks.json"), join(temp, "frameworks.json"));
    copyFileSync(join(root, "tests/package-diet/frameworks.ts"), join(temp, "frameworks.ts"));
    const output = execFileSync(process.execPath, ["--experimental-strip-types", "frameworks.ts"], cwd);
    assert.match(output, /checked \d+ framework package and release line pairs in the SDK and CLI/);

    const installed = "node_modules/@velella/ebb";
    const report = "conformance-result.json";
    const conformance = execFileSync(
      process.execPath,
      [
        `${installed}/dist/src/bin.js`,
        "conformance",
        "consumer",
        "--vectors",
        `${installed}/conformance/fixtures/frameworks/vectors.json`,
        "--report",
        report,
        "--",
        process.execPath,
        `${installed}/dist/conformance/adapters/ebb-js.js`,
      ],
      cwd,
    );
    const result = JSON.parse(readFileSync(join(temp, report), "utf8"));
    assert.deepEqual([result.fail, result.skipped], [0, 0], conformance);
    assert.ok(result.pass > 0);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
