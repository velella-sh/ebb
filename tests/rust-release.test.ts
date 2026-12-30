import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parse } from "yaml";
import { manifests, platforms } from "../tools/release/rust-npm.ts";
import { planRelease } from "../tools/scorecard/release-signatures.js";

test("the launcher lists a package for each of the seven built targets, at its own version", async () => {
  const all = manifests("1.2.3-alpha.0");
  assert.equal(all.platforms.length, 7);
  assert.deepEqual(
    all.launcher.optionalDependencies,
    Object.fromEntries(all.platforms.map(({ manifest }) => [manifest.name, "1.2.3-alpha.0"])),
  );
  const { jobs } = parse(await readFile(".github/workflows/rust-release.yml", "utf8"));
  const built = jobs.build.strategy.matrix.include.map(({ target }: { target: string }) => target);
  const macos = jobs["build-macos"].steps.find((step: { run?: string }) => step.run?.includes("for target in")).run;
  for (const { target, os } of platforms)
    assert.ok(os === "darwin" ? macos.includes(target) : built.includes(target), target);
});

test("a Rust release publishes only from its own tag and never moves npm latest", async () => {
  const text = await readFile(".github/workflows/rust-release.yml", "utf8");
  const { jobs } = parse(text);
  for (const id of ["npm", "crates", "github-release"])
    assert.match(jobs[id].if, /github\.event_name == 'push' && startsWith\(github\.ref, 'refs\/tags\/rust-v'\)/);
  assert.equal(text.match(/npm publish /g)?.length, 1);
  assert.match(text, /npm publish "\.\/\$file" .*--tag next/);
  assert.match(text, /--latest=false/);
});

test("the release audit expects every Rust asset signed and listed", () => {
  const listing = ["SHA256SUMS", "ebb.tar.gz"];
  const signed = [...listing, ...listing.map((name) => `${name}.sigstore.json`), "release-provenance.intoto.jsonl"];
  assert.equal(planRelease("rust-v0.4.0-alpha.0", signed).kind, "rust");
  assert.deepEqual(planRelease("rust-v0.4.0-alpha.0", signed).missing, []);
  assert.equal(planRelease("rust-v0.4.0-alpha.0", listing).missing.length, 2);
});
