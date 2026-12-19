import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parse } from "yaml";

const load = async (name: string) => parse(await readFile(`.github/workflows/${name}.yml`, "utf8"));

test("the version pull request is opened and set to merge through the required checks", async () => {
  const { jobs } = await load("release-prepare");
  const run = jobs.prepare.steps.map((s: { run?: string }) => s.run ?? "").join("\n");
  assert.match(run, /gh pr merge .*--auto --squash/);
  assert.match(run, /prepare\.js/);
  assert.equal(jobs.prepare.needs, "ready");
});

test("tagging waits for green checks and then dispatches the release, never tagging by hand", async () => {
  const { jobs } = await load("release-prepare");
  const steps = jobs.tag.steps.map((s: { name?: string }) => s.name);
  assert.ok(steps.indexOf("Wait for green checks on the merge commit") < steps.indexOf("Tag and start the release"));
  const tag = jobs.tag.steps.find((s: { name?: string }) => s.name === "Tag and start the release");
  assert.match(tag.run, /gh workflow run release\.yml .*--ref "v\$VERSION" -f "tag=v\$VERSION"/);
});

test("a failed verification deprecates the version and never unpublishes", async () => {
  const text = await readFile(".github/workflows/release-verify.yml", "utf8");
  const { jobs } = parse(text);
  assert.match(jobs.rollback.if, /ok == 'false'/);
  assert.doesNotMatch(text, /npm unpublish/);
  assert.match(await readFile("tools/release/rollback.ts", "utf8"), /"deprecate"/);
  assert.equal(jobs.record.needs.includes("verify"), true);
});
