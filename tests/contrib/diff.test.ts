import assert from "node:assert/strict";
import { test } from "node:test";
import { verify } from "../../tools/contrib/verify.js";
import { changes, inspect } from "../../tools/contrib/diff.js";
test("only registry data can enter a submission", () => {
  const doc = (...rules: unknown[]) => JSON.stringify({ schemaVersion: "ebb.registry.v2", rules });
  const before = doc({ id: "a" }, { id: "b" }),
    after = doc({ id: "a", title: "updated" }, { id: "c" });
  for (const path of ["tools/build.ts", "registry/../script.json", "registry/sources.lock.json"])
    assert.throws(() => changes(path, before, after));
  const result = changes("registry/npm.json", before, after);
  assert.deepEqual(
    [result.added, result.changed, result.removed].map((group) => group.map((r) => r.id)),
    [["c"], ["a"], ["b"]],
  );
  assert.throws(() => changes(result.path, before, doc({ id: "a" }, { id: "a" })));
});

import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("base inspection creates a data artifact and rejects mixed commits", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "ebb-inspect-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  git("remote", "add", "origin", cwd);
  mkdirSync(join(cwd, "registry"));
  function commit() {
    git("add", "registry", "package.json");
    git("-c", "user.name=test", "-c", "user.email=test@example.org", "commit", "-qm", "fixture");
    return git("rev-parse", "HEAD");
  }
  writeFileSync(join(cwd, "package.json"), "{}");
  const path = join(cwd, "registry/go.json");
  writeFileSync(path, JSON.stringify({ schemaVersion: "ebb.registry.v2", rules: [] }));
  const base = commit();
  writeFileSync(path, JSON.stringify({ schemaVersion: "ebb.registry.v2", rules: [{ id: "go" }] }));
  const data = commit();
  writeFileSync(join(cwd, "package.json"), '{"scripts":{"install":"exit 1"}}');
  const mixed = commit();
  git("switch", "--detach", "-q", base);
  const event = join(cwd, "event.json");
  const artifact = join(cwd, "submission.json");
  for (const sha of [mixed, data]) {
    git("update-ref", "refs/pull/1/head", sha);
    writeFileSync(event, JSON.stringify({ number: 1, pull_request: { head: { sha } } }));
    execFileSync(process.execPath, [resolve("dist/tools/contrib/diff.js")], {
      cwd,
      env: {
        ...process.env,
        GITHUB_EVENT_PATH: event,
        GITHUB_OUTPUT: join(cwd, "out"),
        GITHUB_STEP_SUMMARY: join(cwd, "summary"),
      },
    });
    if (sha === mixed) assert.throws(() => readFileSync(artifact), /ENOENT/);
    else assert.deepEqual(JSON.parse(readFileSync(artifact, "utf8")).files[0].added, [{ id: "go" }]);
    assert.equal(git("rev-parse", "HEAD"), base);
  }

  const root = process.cwd();
  try {
    process.chdir(cwd);
    const artifactFiles = JSON.parse(readFileSync(artifact, "utf8")).files;
    await assert.rejects(verify({ files: [] }, data), /Artifact mismatch/);
    assert.deepEqual(inspect(base, data), artifactFiles);
    git("switch", "--detach", "-q", data);
    writeFileSync(path, JSON.stringify({ schemaVersion: "ebb.registry.v2", rules: [] }));
    const removal = commit();
    git("switch", "--detach", "-q", data);
    await assert.rejects(verify({ files: inspect(data, removal) }, removal), /Removal or change budget exceeded/);
    assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
  } finally {
    process.chdir(root);
  }
});

test("incomplete or malformed registry data cannot produce a contribution", () => {
  const path = "registry/npm.json";
  const before = '{"schemaVersion":"ebb.registry.v2","rules":[]}';
  for (const after of [
    "{",
    "{}",
    '{"schemaVersion":"ebb.registry.v2"}',
    '{"schemaVersion":"ebb.registry.v2","rules":[{}]}',
  ]) {
    assert.throws(() => changes(path, before, after), /JSON|Expected v2 registry|Invalid rule identity/);
  }
});
