import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import { nextRelease } from "../../tools/release/prepare.js";

const load = async (name: string) => parse(await readFile(`.github/workflows/${name}.yml`, "utf8"));

test("the version pull request is opened and set to merge through the required checks", async () => {
  const { jobs } = await load("release-prepare");
  const run = jobs.prepare.steps.map((s: { run?: string }) => s.run ?? "").join("\n");
  assert.match(run, /gh pr merge .*--auto --squash/);
  assert.match(run, /prepare\.js/);
  const merge = jobs.prepare.steps.find((s: { run?: string }) => s.run?.includes("gh pr merge"));
  assert.equal(merge.env.GH_TOKEN, "${{ secrets.EBB_DATA_AUTOMATION_TOKEN }}");
  assert.equal(jobs.prepare.needs, "ready");
});

test("tagging waits for green checks and then dispatches the release, never tagging by hand", async () => {
  const { jobs } = await load("release-prepare");
  const steps = jobs.tag.steps.map((s: { name?: string }) => s.name);
  assert.ok(steps.indexOf("Wait for green checks on the merge commit") < steps.indexOf("Tag and start the release"));
  const tag = jobs.tag.steps.find((s: { name?: string }) => s.name === "Tag and start the release");
  // The tag push itself starts release.yml, so it must not come from the workflow token.
  assert.match(tag.run, /git push origin "v\$VERSION"/);
  assert.doesNotMatch(tag.run, /gh workflow run/);
  assert.equal(tag.env.GH_TOKEN, "${{ secrets.EBB_DATA_AUTOMATION_TOKEN }}");
});

test("a failed verification deprecates the version and never unpublishes", async () => {
  const text = await readFile(".github/workflows/release-verify.yml", "utf8");
  const { jobs } = parse(text);
  assert.match(jobs.rollback.if, /ok == 'false'/);
  assert.doesNotMatch(text, /npm unpublish/);
  assert.match(await readFile("tools/release/rollback.ts", "utf8"), /"deprecate"/);
  assert.equal(jobs.record.needs.includes("verify"), true);
});

test("verification only runs a release tag that main contains", async () => {
  const { jobs } = await load("release-verify");
  const [, checkout, tag] = jobs.verify.steps;
  assert.equal(checkout.with.ref, undefined);
  assert.match(tag.run, /merge-base --is-ancestor "refs\/tags\/\$TAG" origin\/main\ngit checkout/);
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

test("0.2.6 through 0.2.10 require public evidence before tagging, publishing and signing the report", async () => {
  const { jobs } = await load("release-prepare");
  const names = jobs.tag.steps.map((s: { name: string }) => s.name);
  assert.ok(names.includes("Check the merged release candidate"));
  assert.ok(names.indexOf("Check the merged release candidate") < names.indexOf("Tag and start the release"));
  const release = await load("release");
  const commands = release.jobs.prepare.steps.map((s: { run: string }) => s.run).join("\n");
  assert.match(commands, /ready\.js "\$TAG"[\s\S]+accept\.js .*npm-release\/velella-ebb-\$\{TAG#v\}\.tgz/);
  const verify = await load("release-verify");
  assert.ok(verify.jobs.record.needs.includes("outside-action"));
  const close = verify.jobs["close-milestone"];
  for (const job of [release.jobs.prepare, verify.jobs.verify])
    assert.ok(job.steps.some((step: { uses: string }) => step.uses === "./.github/actions/release-readers"));
  assert.match(close.steps[0].run, /0\.2\.7\) milestone=15; issue=2446/);
  assert.match(close.steps[0].run, /0\.2\.8\) milestone=16; issue=2499/);
  assert.match(close.steps[0].run, /0\.2\.9\) milestone=17; issue=2556/);
  assert.match(close.steps[0].run, /0\.2\.10\) milestone=18; issue=2608/);
  assert.match(close.if, /0\.2\.9/);
  assert.match(close.if, /0\.2\.10/);
  assert.deepEqual(close.needs, ["verify", "record"]);
  assert.deepEqual(close.permissions, { issues: "write" });
  assert.match(close.if, /needs.record.result == 'success'/);
  assert.match(JSON.stringify(verify.jobs.record.steps), /Dangerous-Workflow/);
});

test("closing the shipped milestone skips readiness, upload and the next version PR", async (t) => {
  const { jobs } = await load("release-prepare");
  const steps = jobs.ready.steps;
  const next = steps.find((s: { id: string }) => s.id === "next");
  const dir = await mkdtemp(join(tmpdir(), "ebb-milestone-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const current = JSON.parse(await readFile("package.json", "utf8")).version;
  for (const [milestone, eligible] of [
    [`v${current}`, false],
    [`v${current.replace(/^0\.2\.10$/, "0.2.11")}`, false],
    [`v${nextRelease(current)}`, true],
  ] as const) {
    const output = join(dir, milestone);
    execFileSync("bash", ["-eo", "pipefail", "-c", next.run], {
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: "milestone",
        MILESTONE: milestone,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: join(dir, "summary"),
      },
    });
    assert.equal((await readFile(output, "utf8")).includes("eligible=true"), eligible);
  }
  assert.equal(
    steps.find((s: { name: string }) => s.name === "Compute readiness").if,
    "steps.next.outputs.eligible == 'true'",
  );
  assert.equal(
    steps.find((s: { with?: { name?: string } }) => s.with?.name === "readiness").if,
    "always() && steps.next.outputs.eligible == 'true'",
  );
  assert.equal(jobs.ready.outputs.eligible, "${{ steps.next.outputs.eligible }}");
  assert.equal(jobs.prepare.if, "needs.ready.outputs.eligible == 'true'");
});

test("no release gate is switched on by a list of versions, so a new version cannot skip one", async () => {
  // Historical one-offs that no later release needs.
  const oneOff = new Set(["Check the public deprecation notice and rule specification"]);
  for (const name of ["release-prepare", "release", "release-verify"]) {
    const { jobs } = await load(name);
    for (const [id, job] of Object.entries<{ steps?: { name?: string; if?: string }[] }>(jobs))
      for (const step of job.steps ?? [])
        if (!oneOff.has(step.name ?? ""))
          assert.doesNotMatch(step.if ?? "", /\d+\.\d+\.\d+/, `${name}:${id}:${step.name}`);
  }
});

test("a dispatched release still publishes the Trivy plugin", async () => {
  const job = (await load("release")).jobs["trivy-plugin"];
  assert.match(job.if, /workflow_dispatch/);
  assert.equal(job.with.publish, true);
});
