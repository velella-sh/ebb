import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";

test("the weekly replay opens or updates the same issue with its version and lookup diff", async () => {
  const { jobs } = parse(await readFile(".github/workflows/renovate-e2e.yml", "utf8"));
  const latest = jobs.latest.steps.find((step: { run?: string }) => step.run).run as string;
  assert.match(latest, /\bset\b[^\n]*pipefail/);
  const report = jobs.alert.steps.find((step: { run?: string }) => step.run).run as string;
  const directory = await mkdtemp(join(tmpdir(), "ebb-renovate-alert-"));
  try {
    const logs = join(directory, "renovate-weekly");
    await mkdir(logs);
    await writeFile(
      join(logs, "renovate-weekly.log"),
      "Renovate 99.1.2 (sha512-fixture)\n\nnot ok 1 - Node fixture\n- expected 27.x\n+ actual 26.x\n",
    );
    const fakeGh = `
gh() {
  case "$1 $2" in
    'issue list') printf '%s\\n' "$EXISTING_ISSUE" ;;
    'issue edit'|'issue create') printf '%s\\n' "$*" ;;
    *) return 1 ;;
  esac
}
`;
    for (const [existing, command] of [
      ["", "create"],
      ["42", "edit 42"],
    ] as const) {
      const output = execFileSync("bash", ["-e", "-o", "pipefail", "-c", fakeGh + report], {
        encoding: "utf8",
        env: {
          ...process.env,
          RUNNER_TEMP: directory,
          GITHUB_REPOSITORY: "velella-sh/ebb",
          GITHUB_SERVER_URL: "https://github.com",
          GITHUB_RUN_ID: "123",
          EXISTING_ISSUE: existing,
        },
      });
      assert.ok(output.startsWith(`issue ${command} --repo velella-sh/ebb `), output);
      const body = await readFile(join(directory, "renovate-weekly-issue.md"), "utf8");
      assert.match(body, /Renovate 99\.1\.2/);
      assert.match(body, /- expected 27\.x\n {4}\+ actual 26\.x/);
      assert.match(body, /https:\/\/github\.com\/velella-sh\/ebb\/actions\/runs\/123/);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
