// Run the benchmark and package build in the data tag, never in the PR's registry.
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { capture, check, run } from "../process/exec.ts";

const [mode, version] = process.argv.slice(2);
check(mode && version && /^\d{4}\.\d{2}\.\d{2}(\.[1-9]\d*)?$/u.test(version), "Supply a mode and a data version.");
const dir = mkdtempSync(join(tmpdir(), "ebb-docs-release-"));
try {
  const bundle = `ebb-data-${version}.json`;
  const patterns = ["--pattern", bundle, "--pattern", `${bundle}.sigstore.json`];
  run("gh", ["release", "download", `data-v${version}`, "--repo", "velella-sh/ebb", "--dir", dir, ...patterns]);
  const archiveFile = join(dir, ".source.tar");
  run("git", ["archive", "--output", archiveFile, `refs/tags/data-v${version}`]);
  run("tar", ["-x", "-f", archiveFile, "-C", dir]);
  rmSync(archiveFile);
  const cwd = dir;
  run("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd });
  run("npm", ["run", "build", "--silent"], { cwd });
  const snapshot = readdirSync(join(dir, "metrics/accuracy"), { recursive: true, encoding: "utf8" })
    .filter((path) => /(^|\/)endoflife-.{4}-.{2}-.{2}\.json$/u.test(path))
    .sort()
    .at(-1);
  check(snapshot, "Missing accuracy snapshot.");
  capture(
    "node",
    ["dist/tools/accuracy/compare.js", `metrics/accuracy/${snapshot}`, "docs-agreement.json", "--recorded"],
    { cwd },
  );
  // The tag owns its packer path, including releases before the tools reorganization.
  const archive = capture("npm", ["run", "pack:release", "--silent", "--", dir], { cwd });
  writeFileSync(join(dir, "docs-packed.txt"), `${statSync(join(dir, archive)).size}\n`);
  run("node", ["dist/tools/docs/docs-numbers.js", mode, join(dir, bundle), version, dir]);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
