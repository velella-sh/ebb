import { execFile } from "node:child_process";
import { constants, existsSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const preload = pathToFileURL(resolve("dist/tests/importers/recorded-fetch-preload.js")).href;
const directories: string[] = [];
after(() => Promise.all(directories.map((path) => rm(path, { recursive: true, force: true }))));

/** A throwaway copy of the data an importer reads and writes, so a CLI run cannot touch the checkout. */
export async function sandbox() {
  const directory = await mkdtemp(join(tmpdir(), "ebb-cli-"));
  directories.push(directory);
  for (const path of ["registry", "cases", "metrics", "tools", "tests/importers/recordings"])
    await cp(path, join(directory, path), { recursive: true, mode: constants.COPYFILE_FICLONE });
  return directory;
}

export async function cli(cwd: string, script: string, args: string[] = [], recording = "") {
  const path = recording && join(cwd, "tests/importers/recordings", recording, "recording.json");
  try {
    const { stdout, stderr } = await run(
      process.execPath,
      ["--import", preload, resolve("dist/tools", `${script}.js`), ...args],
      {
        cwd,
        maxBuffer: 64 * 1024 * 1024,
        env: {
          ...process.env,
          EBB_RECORDING: path && existsSync(path) ? path : "",
          GIT_DIR: resolve(".git"),
        },
      },
    );
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}
