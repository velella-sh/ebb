import { nextRelease } from "../release/prepare.js";
import { readFileSync } from "node:fs";
import { compareStrictSemver } from "../../src/vers/semver.js";
import { git } from "../schema-evolution/baseline.js";
import { readRegister } from "../schema-evolution/register.js";
import { diffContract, unannouncedBreaks } from "./diff.js";
import { generators, readSnapshot, snapshotPath } from "./snapshots.js";

const workspace = process.cwd();
const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const publishedTags = JSON.parse(readFileSync(process.argv[3] ?? "", "utf8")) as string[];
const ancestors = new Set(git(workspace, "tag", "--merged", "HEAD").trim().split("\n"));
const releases = publishedTags
  .filter((tag) => /^v\d+\.\d+\.\d+$/u.test(tag) && ancestors.has(tag))
  .map((tag) => tag.slice(1))
  .sort((a, b) => compareStrictSemver(b, a));
const target = process.argv[2] !== "--release" && releases[0] === version ? nextRelease(version) : version;
console.log("Public contract target: " + target);
const previous = releases.find((release) => compareStrictSemver(release, version) < 0);
const ref = process.argv[2] === "--release" ? previous && `refs/tags/v${previous}` : process.argv[2];
if (!ref) throw new Error("Expected a base ref, or an earlier published release for --release.");
const base = git(workspace, "rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`).trim();
const files = new Set(git(workspace, "ls-tree", "-r", "--name-only", base, "--", "api").trim().split("\n"));
const published = new Map(
  releases.map((release) => {
    const tag = `refs/tags/v${release}`;
    const manifest = JSON.parse(git(workspace, "show", `${tag}:package.json`)) as { version: string };
    if (manifest.version !== release) throw new Error(`Package version at ${tag} does not match the release.`);
    return [release, readRegister(workspace, tag).contracts ?? []] as const;
  }),
);
const changes = (Object.keys(generators) as (keyof typeof generators)[]).flatMap((name) => {
  const path = snapshotPath(name);
  const before = files.has(path) ? JSON.parse(git(workspace, "show", `${base}:${path}`)) : undefined;
  return diffContract(path, before, readSnapshot(name));
});
const register = readRegister(workspace);
const blocked = unannouncedBreaks(changes, register.contracts ?? [], published, target, register.waivers);
console.log(`Public contract changes from ${ref} (${base.slice(0, 12)}):`);
if (!changes.length) console.log("No changes.");
for (const change of changes) {
  const label = blocked.includes(change)
    ? "breaking, unannounced"
    : change.kind === "breaking"
      ? "breaking, announced"
      : "additive";
  console.log(`${label}: ${change.file}#${change.pointer}: ${change.summary}`);
}
if (blocked.length) process.exitCode = 1;
