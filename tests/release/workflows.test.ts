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

test("conformance recovery requires a successful tagged release and an absent archive", async () => {
  const { jobs, on } = await load("conformance-asset");
  assert.equal(on.workflow_dispatch.inputs.release_run.required, true);
  const [guard, download, provenance] = jobs.publish.steps;
  assert.equal(guard.if, "inputs.release_run");
  assert.match(guard.run, /\.path == "\.github\/workflows\/release\.yml" and \.conclusion == "success"/);
  assert.match(guard.run, /\.head_branch == \$tag and \.head_sha == \$sha/);
  assert.match(guard.run, /startswith\("ebb-conformance-"\) \| not/);
  assert.equal(download.with["run-id"], "${{ inputs.release_run || github.run_id }}");
  assert.match(provenance.run, /if \[\[ "\$GITHUB_REF" == refs\/heads\/main \]\]/);
  assert.equal((await load("release")).jobs["conformance-asset"].permissions.actions, "read");
});

test("release evidence records the Scorecard without editing the README", async () => {
  const { jobs } = await load("release-verify");
  const script = jobs.record.steps.map((s: { run?: string }) => s.run ?? "").join("\n");
  assert.match(script, /metrics\/scorecard\/after-\$VERSION\.json/);
  assert.doesNotMatch(script, /README\.md/);
});

test("0.2.6 requires public evidence before tagging, publishing and signing the report", async () => {
  const { jobs } = await load("release-prepare");
  const names = jobs.tag.steps.map((s: { name: string }) => s.name);
  assert.ok(names.includes("Check the merged release candidate"));
  assert.ok(names.indexOf("Check the merged release candidate") < names.indexOf("Tag and start the release"));
  const release = await load("release");
  const commands = release.jobs.prepare.steps.map((s: { run: string }) => s.run).join("\n");
  assert.match(commands, /ready\.js v0\.2\.6[\s\S]+accept\.js .*npm-release\/velella-ebb-0\.2\.6\.tgz/);
  const verify = await load("release-verify");
  assert.ok(verify.jobs.record.needs.includes("outside-action"));
  const close = verify.jobs["close-milestone"];
  assert.deepEqual(close.needs, ["verify", "record"]);
  assert.deepEqual(close.permissions, { issues: "write" });
  assert.match(close.if, /needs.record.result == 'success'/);
  assert.match(JSON.stringify(verify.jobs.record.steps), /Dangerous-Workflow/);
});
