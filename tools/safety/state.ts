// The scheduled importer jobs own one state ref each. A failed compare never updates another importer.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { capture, check, run } from "../process/exec.ts";

const [mode, importer, state] = process.argv.slice(2);
check(
  importer && /^[a-z0-9]+(-[a-z0-9]+)*$/u.test(importer) && state,
  "Supply a mode, an importer and a state directory.",
);
const ref = `refs/heads/safety/state/${importer}`;
const files = ["metrics/safety/quarantine.json", "tools/importers/switches.json"];

if (mode === "read") {
  mkdirSync(state, { recursive: true });
  let exists = true;
  try {
    capture("git", ["ls-remote", "--exit-code", "origin", ref]);
  } catch (error) {
    // Exit 2 means the ref does not exist; anything else is a real failure.
    if ((error as { status?: number }).status !== 2) throw error;
    exists = false;
  }
  if (exists) {
    run("git", ["fetch", "--no-tags", "origin", ref]);
    writeFileSync(join(state, "parent"), `${capture("git", ["rev-parse", "FETCH_HEAD"])}\n`);
    for (const path of files) {
      writeFileSync(join(state, basename(path)), `${capture("git", ["show", `FETCH_HEAD:${path}`])}\n`);
    }
  } else {
    for (const path of files) copyFileSync(path, join(state, basename(path)));
  }
} else if (mode === "write") {
  if (existsSync(join(state, "decision"))) {
    const parentFile = join(state, "parent");
    const parent = existsSync(parentFile) ? readFileSync(parentFile, "utf8").trim() : "";
    const scratch = mkdtempSync(join(tmpdir(), "ebb-state-"));
    try {
      const env = { ...process.env, GIT_INDEX_FILE: join(scratch, "index") };
      for (const path of files) {
        const blob = capture("git", ["hash-object", "-w", join(state, basename(path))], { env });
        run("git", ["update-index", "--add", "--cacheinfo", `100644,${blob},${path}`], { env });
      }
      const tree = capture("git", ["write-tree"], { env });
      const bot = [
        "-c",
        "user.name=github-actions[bot]",
        "-c",
        "user.email=41898282+github-actions[bot]@users.noreply.github.com",
      ];
      const parents = parent ? ["-p", parent] : [];
      const commit = capture("git", [...bot, "commit-tree", tree, ...parents, "-m", `Record ${importer} safety run`], {
        env,
      });
      run("git", ["push", `--force-with-lease=${ref}:${parent}`, "origin", `${commit}:${ref}`], { env });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
} else {
  process.exit(2);
}
