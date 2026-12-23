import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { describe, it } from "node:test";
import { cli, sandbox } from "../importers/sandbox.js";

/** A shell script on PATH, standing in for a command that would reach the network. */
async function fake(directory: string, name: string, script: string) {
  await mkdir(join(directory, "bin"), { recursive: true });
  await writeFile(join(directory, "bin", name), `#!/bin/sh\n${script}\n`);
  await chmod(join(directory, "bin", name), 0o755);
}

async function withPath<T>(directory: string, run: () => Promise<T>): Promise<T> {
  const before = process.env.PATH;
  process.env.PATH = `${join(directory, "bin")}${delimiter}${before}`;
  try {
    return await run();
  } finally {
    process.env.PATH = before;
  }
}

async function releaseSandbox() {
  const directory = await sandbox();
  await cp("package.json", join(directory, "package.json"));
  await cp("DECISIONS.md", join(directory, "DECISIONS.md"));
  return directory;
}

describe("release command lines", { skip: process.platform === "win32" }, () => {
  it("reports every unreadable public fact as not ready", async () => {
    const directory = await releaseSandbox();
    await fake(directory, "gh", "exit 1");
    await fake(directory, "npm", "exit 1");
    await withPath(directory, async () => {
      for (const version of ["0.2.6", "0.2.8", "0.2.11", "0.3.0"]) {
        const result = await cli(directory, "release/ready", [`v${version}`, `${version}.md`]);
        assert.equal(result.code, 1, result.stdout);
        const report = JSON.parse(await readFile(join(directory, `${version}.md.json`), "utf8")) as { ready: boolean };
        assert.equal(report.ready, false);
      }
    });
    const usage = await cli(directory, "release/ready");
    assert.match(usage.stderr, /Usage/u);
  });

  it("reads the milestone, the main checks and the closed epics through gh", async () => {
    const directory = await releaseSandbox();
    await fake(
      directory,
      "gh",
      `case "$*" in
  *milestones?state*) echo '[{"number":7,"title":"v0.3.0","state":"open","open_issues":0}]' ;;
  *commits/main) echo '{"sha":"abc"}' ;;
  *check-runs*) echo '[{"check_runs":[{"html_url":"u","name":"ci","conclusion":"success"}]}]' ;;
  *head_sha*) echo '[{"workflow_runs":[{"id":1,"path":".github/workflows/ci.yml","name":"CI","conclusion":"success"}]}]' ;;
  *jobs*) echo '[{"jobs":[{"html_url":"u","name":"test","conclusion":"success"}]}]' ;;
  *) echo '{"state":"closed"}' ;;
esac`,
    );
    await fake(directory, "npm", "exit 0");
    await withPath(directory, () => cli(directory, "release/ready", ["v0.3.0", "report.md"]));
    assert.match(await readFile(join(directory, "report.md"), "utf8"), /Release readiness for 0\.3\.0/u);
  });

  it("proves the timing and coverage evidence from the main run", async () => {
    const directory = await releaseSandbox();
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    await fake(
      directory,
      "gh",
      `case "$*" in
  *"run list"*) echo '[{"databaseId":1}]' ;;
  *"run download"*)
    for last; do :; done
    mkdir -p "$last/after-tidy" "$last/module-coverage"
    echo '{"mainCI":{"commit":"${commit}","node24CheckStepSeconds":60}}' > "$last/after-tidy/after-tidy.json"
    printf 'LF:10\\nLH:9\\nBRF:4\\nBRH:3\\n' > "$last/module-coverage/lcov.info" ;;
  *) echo '{"title":"0.2.1","state":"closed"}' ;;
esac`,
    );
    await withPath(directory, async () => {
      const timing = await cli(directory, "release/ready", ["--evidence", "tests-tidy-6"]);
      assert.equal(JSON.parse(timing.stdout).coverage.LH, 9, timing.stderr);
      const debt = await cli(directory, "release/ready", ["--evidence", "milestone-debt-6"]);
      assert.match(debt.stdout, /0\.2\.1 closed/u);
      const unknown = await cli(directory, "release/ready", ["--evidence", "nothing"]);
      assert.match(unknown.stderr, /Unknown release evidence key/u);
    });
  });

  it("stops acceptance on failed pages and a tarball that differs from the published one", async () => {
    const directory = await releaseSandbox();
    await fake(directory, "node", "exit 0");
    await fake(directory, "curl", `echo '<loc>https://velella.sh/ebb/versions/x/</loc> property="og:image"'`);
    await writeFile(join(directory, "package.tgz"), "bytes");
    await withPath(directory, async () => {
      for (const version of ["0.2.8", "0.2.9", "0.2.10"]) {
        await writeFile(join(directory, "report.json"), JSON.stringify({ version, epics: [] }));
        const result = await cli(directory, "release/accept", [
          "report.json",
          "package.tgz",
          "out.json",
          "0".repeat(64),
        ]);
        assert.equal(result.code, 1);
        assert.match(result.stderr, /tarball-hash/u);
      }
    });
    const usage = await cli(directory, "release/accept");
    assert.match(usage.stderr, /Usage/u);
  });
});
