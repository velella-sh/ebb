import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { QUICKSTART_PURL } from "../../tools/bench/quickstart-time.js";

const bin = resolve("dist/src/bin.js");
const hook = pathToFileURL(resolve("dist/tests/quickstart/trace-hook.js")).href;

function loaded(args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "ebb-cli-lazy-"));
  const file = join(dir, "trace.txt");
  try {
    const result = spawnSync(process.execPath, ["--import", hook, bin, ...args], {
      encoding: "utf8",
      env: { ...process.env, EBB_QUICKSTART_TRACE: file, EBB_DATA_DIR: join(dir, "ebb-data"), NO_COLOR: "1" },
    });
    const modules = readFileSync(file, "utf8")
      .split("\n")
      .flatMap((record) => /^load .*\/dist\/src\/(.+\.js)$/u.exec(record)?.[1] ?? []);
    return { result, modules };
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}

// The module that implements each command's handler. A command must load its own handler and no other.
const handlers = {
  check: "check.js",
  "check-all": "check-all.js",
  "as-of": "as-of.js",
  upcoming: "upcoming.js",
  replacement: "replacement.js",
  "rules-for": "rules-for.js",
  predict: "predict.js",
  "pick-version": "pick-version.js",
  "mcp/index": "mcp/index.js",
  "sbom/index": "sbom/index.js",
} as const;

test("cli.ts imports no command handler statically", () => {
  const source = readFileSync("src/cli.ts", "utf8");
  const staticImports = [...source.matchAll(/^import (?!type\b)[^;]*? from "([^"]+)";/gmu)].map((match) => match[1]!);
  for (const name of Object.keys(handlers)) {
    assert.ok(!staticImports.includes(`./${name}.js`), `${name} must be imported dynamically`);
  }
});

test("check loads only check code and upcoming loads only upcoming code", () => {
  const check = loaded(["check", QUICKSTART_PURL]);
  assert.equal(check.result.status, 1, check.result.stderr);
  assert.ok(check.modules.includes("check.js"));
  for (const [name, file] of Object.entries(handlers)) {
    if (file !== "check.js") assert.ok(!check.modules.includes(file), `check must not load ${name}`);
  }

  const upcoming = loaded(["upcoming"]);
  assert.ok(upcoming.modules.includes("upcoming.js"));
  assert.ok(!upcoming.modules.includes("check.js"), "upcoming must not load check code");
  assert.ok(!upcoming.modules.includes("mcp/index.js"));
});
