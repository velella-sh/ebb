import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

test("the composite Action pins its own npm version, forwards path safely, and propagates failure", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "ebb-validate-action-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  await writeFile(join(temp, "npm"), '#!/usr/bin/env bash\nprintf "%s\\n" "$@"\nexit 1\n', { mode: 0o755 });
  const action = parse(await readFile("validate/action.yml", "utf8"));
  const { version } = JSON.parse(await readFile("package.json", "utf8"));
  const execute = (path: string, ref: string) =>
    spawnSync("bash", ["-e", "-c", action.runs.steps[0].run], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${temp}${delimiter}${process.env.PATH}`,
        EBB_PATH: path,
        EBB_ACTION_PATH: resolve("validate"),
        EBB_ACTION_REF: ref,
      },
    });
  const clean = execute("", `v${version}`);
  assert.equal(clean.status, 1);
  const npm = [
    "exec",
    "--yes",
    "--ignore-scripts",
    `--package=@velella/ebb@${version}`,
    "--",
    "ebb",
    "validate",
    "--format",
    "github",
  ];
  assert.equal(clean.stdout, [...npm, ""].join("\n"));
  const path = "-odd path $(false).json";
  const invalid = execute(path, `v${version}`);
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, [...npm, "--", path, ""].join("\n"));
  const wrongTag = execute("", "v0.0.0");
  assert.equal(wrongTag.status, 2);
  assert.match(wrongTag.stdout, /does not match/u);
});
