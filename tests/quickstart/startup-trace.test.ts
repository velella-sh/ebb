import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { VERSION } from "../../src/version.js";
import { QUICKSTART_PURL } from "../../tools/bench/quickstart-time.js";

const bin = resolve("dist/src/bin.js");
const hook = pathToFileURL(resolve("dist/tests/quickstart/trace-hook.js")).href;

function run(args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "ebb-cli-trace-"));
  const file = join(dir, "trace.txt");
  try {
    const result = spawnSync(process.execPath, ["--import", hook, bin, ...args], {
      encoding: "utf8",
      env: { ...process.env, EBB_QUICKSTART_TRACE: file, EBB_DATA_DIR: join(dir, "ebb-data"), NO_COLOR: "1" },
    });
    const trace = readFileSync(file, "utf8").split("\n");
    return { result, trace };
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}

test("bin --version and --help avoid the CLI and lifecycle data", () => {
  for (const [args, expected] of [
    [["--version"], `ebb ${VERSION}\n`],
    [["--help"], "Usage:"],
  ] as const) {
    const { result, trace } = run([...args]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(expected), result.stdout);
    assert.equal(result.stderr, "");
    assert.ok(!trace.some((record) => /\/src\/(?:cli\.js|data\/)|\/registry\//u.test(record)), trace.join("\n"));
  }
});

test("one npm check excludes unrelated registry files and command modules", () => {
  const { result, trace } = run(["check", QUICKSTART_PURL]);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /npm\.package\.request\.deprecated/u);
  assert.match(result.stdout, /https:\/\/velella\.sh\/ebb\/rules\/npm-package-request-deprecated\//u);
  const registryReads = trace.flatMap((record) => {
    const file = /^read .+\/registry\/([^/]+\.json)$/u.exec(record)?.[1];
    return file ? [file] : [];
  });
  assert.deepEqual([...new Set(registryReads)].sort(), ["npm.json", "osv.json"]);

  assert.ok(
    !trace.some((record) =>
      /\/src\/(?:as-of\.js|bridge\/|check-all\.js|conformance\/|data-update\.js|diff\.js|forecast\.js|mcp\/|predict\.js|sbom\/|xeol\/)/u.test(
        record,
      ),
    ),
    trace.join("\n"),
  );
});
