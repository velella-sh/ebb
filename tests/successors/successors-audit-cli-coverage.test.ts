import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { markdownText } from "../../tools/successors-audit.js";
import { rule } from "../coverage-report/fixture.js";

const tool = "dist/tools/successors-audit.js";

function run(...args: string[]) {
  return spawnSync(process.execPath, [tool, ...args], { encoding: "utf8" });
}

async function registryDir() {
  const dir = await mkdtemp(join(tmpdir(), "ebb-successors-"));
  const rules = [
    rule("text", { replacement: "Switch to | Managed `Example` service: now" }),
    rule("none", { replacement: "No supported replacement" }),
  ];
  await writeFile(join(dir, "nodejs.json"), JSON.stringify({ rules }));
  await writeFile(join(dir, "ignored.json"), JSON.stringify({ notRules: true }));
  await writeFile(join(dir, "readme.txt"), "skip");
  return dir;
}

test("markdownText escapes table syntax and collapses whitespace", () => {
  assert.equal(markdownText("  a |  b\n`c`:d <e> "), "a \\| b \\`c\\`&#58;d \\<e\\>");
});

test("the CLI prints a markdown report", async () => {
  const dir = await registryDir();
  try {
    const result = run("--registry", dir);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /# Successor coverage audit/);
    assert.match(result.stdout, /\| nodejs \| 2 \|/);
    assert.match(result.stdout, /\\\| Managed/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the CLI prints JSON and enforces --require-complete", async () => {
  const dir = await registryDir();
  try {
    const json = run("--registry", dir, "--json");
    assert.equal(json.status, 0);
    assert.equal((JSON.parse(json.stdout) as { rules: number }).rules, 2);
    const strict = run("--registry", dir, "--json", "--require-complete");
    assert.equal(strict.status, 1);
    assert.match(strict.stderr, /nodejs: text has no structured successor evidence/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the CLI fails when no rules are loaded", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-successors-empty-"));
  try {
    await mkdir(join(dir, "sub"));
    const result = run("--registry", dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /No registry rules were loaded/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
