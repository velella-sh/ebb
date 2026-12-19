import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
  INVENTORY_PATH,
  stageInventoryBranch,
  diffNames,
  fileAt,
  git,
} from "../tools/coverage/publish-inventory-pr.js";

async function repoWithTarget(): Promise<string> {
  const repo = await mkdtemp(join(tmpdir(), "ebb-inventory-repo-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("init", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "test");
  await mkdir(join(repo, "tools/coverage/expected"), { recursive: true });
  await writeFile(join(repo, INVENTORY_PATH), '{"reviewed":1}\n');
  await writeFile(join(repo, "README.md"), "target\n");
  git("add", ".");
  git("commit", "-m", "target");
  git("checkout", "-b", "feature");
  await writeFile(join(repo, "extra.txt"), "feature only\n");
  git("add", "extra.txt");
  git("commit", "-m", "feature");
  return repo;
}

test("a changed inventory branch is cut from the target and contains only that file", async () => {
  const repo = await repoWithTarget();
  try {
    const result = stageInventoryBranch({
      repo,
      target: "main",
      branch: "importers/actions-inventory",
      contents: '{"reviewed":2}\n',
    });
    assert.equal(result.status, "ready");
    assert.deepEqual(result.files, [INVENTORY_PATH]);
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    assert.equal(git("show", "importers/actions-inventory:README.md"), "target\n");
    assert.throws(() => git("show", "importers/actions-inventory:extra.txt"));
    assert.equal(git("merge-base", "main", "importers/actions-inventory").trim(), git("rev-parse", "main").trim());
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

test("an inventory that already matches the target is a no-change", async () => {
  const repo = await repoWithTarget();
  try {
    const contents = await readFile(join(repo, INVENTORY_PATH), "utf8");
    const result = stageInventoryBranch({
      repo,
      target: "main",
      branch: "importers/actions-inventory",
      contents,
    });
    assert.equal(result.status, "no-change");
    assert.deepEqual(result.files, []);
    assert.throws(() =>
      execFileSync("git", ["rev-parse", "importers/actions-inventory"], { cwd: repo, stdio: "ignore" }),
    );
  } finally {
    await rm(repo, { recursive: true, force: true });
  }
});

const script = resolve("dist/tools/coverage/publish-inventory-pr.js");
const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();

async function repo(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "ebb-publish-cov-"));
  const run = (...args: string[]) => git(dir, args);
  run("init", "-b", "main");
  run("config", "user.email", "test@example.com");
  run("config", "user.name", "test");
  await mkdir(join(dir, "tools/coverage/expected"), { recursive: true });
  await writeFile(join(dir, INVENTORY_PATH), '{"v":1}\n');
  run("add", ".");
  run("commit", "-m", "base");
  run("update-ref", "refs/remotes/origin/main", "HEAD");
  return dir;
}

test("git helpers report output, tolerate allowed failures and throw otherwise", async () => {
  const dir = await repo();
  try {
    assert.match(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]), /^main/u);
    assert.equal(git(dir, ["show", "nope:missing"], { allowFailure: true }), "");
    assert.throws(() => git(dir, ["show", "nope:missing"]));
    assert.equal(fileAt(dir, "main", INVENTORY_PATH), '{"v":1}\n');
    assert.equal(fileAt(dir, "main", "absent.txt"), undefined);
    assert.deepEqual(diffNames(dir, "main", "main"), []);
    git(dir, ["checkout", "-b", "topic"]);
    await writeFile(join(dir, "a.txt"), "a");
    await writeFile(join(dir, "b.txt"), "b");
    git(dir, ["add", "."]);
    git(dir, ["commit", "-m", "topic"]);
    assert.deepEqual(diffNames(dir, "main", "topic"), ["a.txt", "b.txt"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("stageInventoryBranch reports no-change for identical bytes and leaves no worktree behind", async () => {
  const dir = await repo();
  try {
    assert.deepEqual(stageInventoryBranch({ repo: dir, target: "main", branch: "inv", contents: '{"v":1}\n' }), {
      status: "no-change",
      files: [],
      branch: "inv",
    });
    const result = stageInventoryBranch({ repo: dir, target: "origin/main", branch: "inv", contents: '{"v":2}\n' });
    assert.deepEqual(result, { status: "ready", files: [INVENTORY_PATH], branch: "inv" });
    assert.equal(fileAt(dir, "inv", INVENTORY_PATH), '{"v":2}\n');
    assert.equal(git(dir, ["worktree", "list"]).trim().split("\n").length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a custom inventory path is staged and committed on its own", async () => {
  const dir = await repo();
  try {
    const result = stageInventoryBranch({
      repo: dir,
      target: "main",
      branch: "custom",
      inventoryPath: "nested/dir/file.json",
      contents: "{}\n",
    });
    assert.deepEqual(result.files, ["nested/dir/file.json"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("stageInventoryBranch refuses to commit when the staged set is not exactly the inventory", async () => {
  const dir = await repo();
  try {
    await writeFile(join(dir, ".gitignore"), "ignored.json\n");
    git(dir, ["add", ".gitignore"]);
    git(dir, ["commit", "-m", "ignore"]);
    assert.throws(() =>
      stageInventoryBranch({
        repo: dir,
        target: "main",
        branch: "bad",
        inventoryPath: "ignored.json",
        contents: "{}\n",
      }),
    );
    assert.equal(git(dir, ["worktree", "list"]).trim().split("\n").length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

async function fakeTools(options: { prState: "OPEN" | "MISSING" }): Promise<{ bin: string; log: string }> {
  const bin = await mkdtemp(join(tmpdir(), "ebb-publish-bin-"));
  const log = join(bin, "calls.log");
  await writeFile(
    join(bin, "git"),
    `#!/bin/sh\ncase "$1" in fetch|push) echo "git $*" >> "${log}"; exit 0;; esac\nexec "${realGit}" "$@"\n`,
  );
  await writeFile(
    join(bin, "gh"),
    `#!/bin/sh\necho "gh $*" >> "${log}"\nif [ "$1 $2" = "pr view" ]; then\n${
      options.prState === "OPEN" ? `echo '{"state":"OPEN"}'; exit 0` : "exit 1"
    }\nfi\nexit 0\n`,
  );
  await chmod(join(bin, "git"), 0o755);
  await chmod(join(bin, "gh"), 0o755);
  return { bin, log };
}

function runMain(dir: string, bin: string, env: Record<string, string | undefined>) {
  return spawnSync(process.execPath, [script], {
    cwd: dir,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      DEFAULT_BRANCH: undefined,
      ...env,
    } as NodeJS.ProcessEnv,
  });
}

test("the CLI pushes the inventory branch and creates a pull request when none is open", async () => {
  const dir = await repo();
  const { bin, log } = await fakeTools({ prState: "MISSING" });
  try {
    await writeFile(join(dir, INVENTORY_PATH), '{"v":2}\n');
    const result = runMain(dir, bin, { DEFAULT_BRANCH: "main" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`inventory diff: ${INVENTORY_PATH.replaceAll(".", "\\.")}`, "u"));
    const calls = await readFile(log, "utf8");
    assert.match(calls, /git fetch origin main/u);
    assert.match(calls, /git push --force origin importers\/actions-inventory:importers\/actions-inventory/u);
    assert.match(calls, /gh pr view importers\/actions-inventory --json state/u);
    assert.match(calls, /gh pr create --head importers\/actions-inventory --base main --title/u);
    assert.doesNotMatch(calls, /gh pr edit/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }
});

test("the CLI edits the existing pull request when one is already open", async () => {
  const dir = await repo();
  const { bin, log } = await fakeTools({ prState: "OPEN" });
  try {
    await writeFile(join(dir, INVENTORY_PATH), '{"v":3}\n');
    const result = runMain(dir, bin, { DEFAULT_BRANCH: "main" });
    assert.equal(result.status, 0, result.stderr);
    const calls = await readFile(log, "utf8");
    assert.match(calls, /gh pr edit importers\/actions-inventory --title/u);
    assert.doesNotMatch(calls, /gh pr create/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }
});

test("the CLI prints no change when the refreshed bytes already match the target", async () => {
  const dir = await repo();
  const { bin, log } = await fakeTools({ prState: "OPEN" });
  try {
    const result = runMain(dir, bin, { DEFAULT_BRANCH: "main" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "no change\n");
    assert.doesNotMatch(await readFile(log, "utf8"), /push|gh /u);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }
});

test("the CLI fails closed without DEFAULT_BRANCH", async () => {
  const dir = await repo();
  const { bin } = await fakeTools({ prState: "OPEN" });
  try {
    const result = runMain(dir, bin, {});
    assert.equal(result.status, 1);
    assert.match(result.stderr, /DEFAULT_BRANCH is required/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  }
});
