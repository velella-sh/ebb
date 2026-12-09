import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { deprecatedMajorRanges } from "../../tools/importers/npm-versions.js";
import { validateSelection } from "../../tools/importers/selection/npm-top.js";

const exec = promisify(execFile);
const preload = pathToFileURL(resolve("dist/tests/importers/fake-npm-preload.js")).href;

async function cli(script: string, args: string[], env: Record<string, string> = {}) {
  try {
    const result = await exec(process.execPath, ["--import", preload, script, ...args], {
      env: { ...process.env, ...env },
      maxBuffer: 64 * 1024 * 1024,
    });
    return { ...result, code: 0 };
  } catch (error) {
    const { stdout, stderr, code } = error as { stdout: string; stderr: string; code: number };
    return { stdout, stderr, code };
  }
}

const TOP = "dist/tools/importers/selection/npm-top.js";
const VERSIONS = "dist/tools/importers/npm-versions.js";

test("deprecatedMajorRanges excludes only prereleases inside the deprecated lines", () => {
  const [range] = deprecatedMajorRanges({
    versions: {
      "0.9.0-beta.1": {},
      "0.9.0": { deprecated: "old" },
      "1.0.0-rc.1": {},
      "1.0.0": { deprecated: "old" },
      "3.0.0-rc.1": {},
    },
  });
  assert.equal(range?.vers, "vers:npm/>=0.9.0|!=1.0.0-rc.1|<=1.0.0");
});

test("npm-top and npm-versions CLIs run end to end against an in-memory registry", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-npm-cli-"));
  try {
    const selectionPath = join(dir, "selection.json");
    const cache = join(dir, "cache");
    const first = await cli(TOP, ["--out", selectionPath, "--cache", cache]);
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /Read \d+ candidate names; \d+ had download figures\. \d+ deprecated at latest/);
    const selection = JSON.parse(await readFile(selectionPath, "utf8"));
    validateSelection(selection);
    assert.equal(selection.packages[0].name, "dep-extra");
    assert.ok(!selection.packages.some(({ name }: { name: string }) => name === "pkg-00009"));

    const cached = await cli(TOP, ["--out", join(dir, "again.json"), "--cache", cache]);
    assert.equal(cached.code, 0, cached.stderr);
    assert.equal(await readFile(join(dir, "again.json"), "utf8"), await readFile(selectionPath, "utf8"));

    const latestOut = join(dir, "latest.json");
    const latest = await cli(VERSIONS, [
      "--mode",
      "latest",
      "--selection",
      selectionPath,
      "--cache",
      join(dir, "versions-cache"),
      "--out",
      latestOut,
    ]);
    assert.equal(latest.code, 0, latest.stderr);
    const latestResult = JSON.parse(await readFile(latestOut, "utf8"));
    assert.ok(latestResult.rules.length > 0);
    assert.ok(latestResult.rules.every(({ event }: { event: string }) => event === "deprecated"));

    const recording = join(dir, "recording.json");
    const recorded = await cli(VERSIONS, [
      "--mode",
      "versions",
      "--selection",
      selectionPath,
      "--cache",
      join(dir, "versions-cache"),
      "--record",
      recording,
    ]);
    assert.equal(recorded.code, 0, recorded.stderr);
    const stdoutResult = JSON.parse(recorded.stdout);
    assert.ok(stdoutResult.rules.some(({ id }: { id: string }) => id.endsWith(".major-1.deprecated")));

    const both = await cli(VERSIONS, [
      "--mode",
      "latest",
      "--selection",
      selectionPath,
      "--record",
      recording,
      "--replay",
      recording,
    ]);
    assert.match(both.stderr, /Choose --record or --replay/);

    const replayed = await cli(VERSIONS, ["--mode", "versions", "--selection", selectionPath, "--replay", recording]);
    assert.equal(replayed.code, 0, replayed.stderr);
    assert.deepEqual(JSON.parse(replayed.stdout).rules, stdoutResult.rules);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("CLIs report invalid arguments and incomplete download scans", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-npm-cli-errors-"));
  try {
    const small = await cli(TOP, ["--out", join(dir, "small.json")], { FAKE_NPM_PACKAGES: "40" });
    assert.equal(small.code, 1);
    assert.match(small.stderr, /Only \d+ packages had download figures; need 10000/);

    assert.match((await cli(VERSIONS, [])).stderr, /Choose --mode latest, --mode versions/);
    const bad = join(dir, "bad.json");
    await writeFile(bad, JSON.stringify({ window: { start: "2026-11-28", end: "2026-11-29" } }));
    assert.match((await cli(VERSIONS, ["--mode", "latest", "--selection", bad])).stderr, /seven-day/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
