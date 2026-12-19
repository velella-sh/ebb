import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parse } from "yaml";

test("the software release keeps GitHub, npm and the v0 tag on the same release channel", async () => {
  const { jobs } = parse(await readFile(".github/workflows/release.yml", "utf8"));
  const classify = jobs.prepare.steps.find((step: { id?: string }) => step.id === "channel");
  assert.equal(classify.env.VERSION, "${{ steps.pack.outputs.version }}");
  assert.equal(jobs.prepare.outputs.prerelease, "${{ steps.channel.outputs.prerelease }}");

  const directory = await mkdtemp(join(tmpdir(), "ebb-release-channel-"));
  try {
    for (const [version, prerelease] of [
      ["0.2.1", false],
      ["0.2.1+local-build", false],
      ["0.2.1-rc.2+preview-build", true],
    ] as const) {
      const output = join(directory, version);
      execFileSync("bash", ["-e", "-c", classify.run], {
        env: { ...process.env, VERSION: version, GITHUB_OUTPUT: output },
      });
      assert.equal(await readFile(output, "utf8"), `prerelease=${prerelease}\n`);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  const npm = jobs.publish.steps.find((step: { name?: string }) => step.name === "Publish to npm with provenance");
  assert.equal(npm.env.PRERELEASE, "${{ needs.prepare.outputs.prerelease }}");
  assert.match(npm.run, /elif \[\[ "\$PRERELEASE" == true \]\]; then\n[^\n]* --tag next/);
  const github = jobs.release.steps.find((step: { name?: string }) => step.name === "Create GitHub Release");
  assert.equal(github.with.prerelease, "${{ needs.prepare.outputs.prerelease == 'true' }}");
  const alias = jobs.release.steps.find((step: { name?: string }) => step.name === "Update major tag (v0)");
  assert.equal(alias.if, "needs.prepare.outputs.prerelease == 'false'");
});

test("JSR uses the same assembled registries and modules as npm, including during recovery", async () => {
  const release = parse(await readFile(".github/workflows/release.yml", "utf8"));
  const recovery = parse(await readFile(".github/workflows/jsr-recovery.yml", "utf8"));
  for (const job of [release.jobs.release, recovery.jobs.publish]) {
    const publish = job.steps.find((step: { run?: string }) => step.run?.includes("deno publish"));
    assert.match(publish.run, /tar -xzf .* --strip-components=1 package\/dist\/src package\/registry\s+deno publish/);
  }
  const job = recovery.jobs.publish;
  assert.match(job.if, /github.ref == 'refs\/heads\/main'/);
  const commands = job.steps.map((step: { run?: string }) => step.run).join("\n");
  assert.match(
    commands,
    /git merge-base --is-ancestor[\s\S]+gh attestation verify[\s\S]+--source-ref "\$ref" --source-digest "\$commit"[\s\S]+deno publish/,
  );
  assert.doesNotMatch(commands, /npm publish/);
});
