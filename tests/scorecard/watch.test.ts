import assert from "node:assert/strict";
import { execFileSync, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";
import {
  behindMain,
  releaseFailures,
  scorecardTable,
  snapshotFrom,
  watchFailures,
} from "../../tools/scorecard/watch.js";

const recorded = JSON.parse(readFileSync("tests/scorecard/fixtures/december-2026-scorecard.json", "utf8"));
const result = snapshotFrom(recorded);
const epoch = Date.parse(result.date);
const week = 7 * 24 * 60 * 60 * 1000;

test("recorded public 6.2 result stops a release dry run", () => {
  assert.deepEqual(releaseFailures(result, epoch), ["Published Scorecard 6.2 is below 7."]);
  const passing = { ...result, score: 7 };
  assert.deepEqual(releaseFailures(passing, epoch + week), []);
  assert.deepEqual(releaseFailures(passing, epoch + week + 1), [
    "The published Scorecard result is older than seven days.",
  ]);
  assert.match(releaseFailures(passing, epoch - 1).join(" "), /future/);
});

test("weekly watcher reports score, check drop and stale main revision", () => {
  const checks = result.checks.map((check) => (check.name === "Fuzzing" ? { ...check, score: 10 } : check));
  assert.deepEqual(watchFailures(result, { ...result, checks }, week + 1), [
    "Published Scorecard 6.2 is below 7.",
    "The published commit is more than seven days behind main.",
    "Fuzzing fell from 10 to 0.",
  ]);
  assert.match(watchFailures(result, result, null).join(" "), /outside.*main/);
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(behindMain(head), 0);
  assert.equal(behindMain("0".repeat(40)), null);
});

test("the visible report uses the recorded data and parser rejects unrelated results", () => {
  const latest = JSON.parse(readFileSync("metrics/scorecard.json", "utf8"));
  const snapshot = snapshotFrom({ ...latest, repo: { name: "github.com/velella-sh/ebb", commit: latest.commit } });
  assert.ok(readFileSync("docs/scorecard.md", "utf8").includes(scorecardTable(snapshot)));
  assert.throws(
    () => snapshotFrom({ ...recorded, repo: { ...recorded.repo, name: "github.com/example/ebb" } }),
    /valid result/,
  );
  assert.throws(() => snapshotFrom({ ...recorded, checks: [{ score: 10 }] }), /invalid check/);
});

test("the weekly job opens a single alert and reuses it on a later score drop", {
  skip: process.platform === "win32",
}, async (t) => {
  const workflow = parse(readFileSync(".github/workflows/scorecard-watch.yml", "utf8")) as {
    jobs: { watch: { steps: { name?: string; run?: string }[] } };
  };
  const step = workflow.jobs.watch.steps.find(({ name }) => name === "Open or update the Scorecard alert");
  assert.ok(step?.run);
  const dir = await mkdtemp(join(tmpdir(), "ebb-scorecard-step-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const body = join(dir, "scorecard-alert.md");
  const gh = `gh() {
    if [ "$1 $2" = "issue list" ]; then
      printf '%s\n' "$EXISTING"
    else
      printf '%s\n' "$1 $2 $3"
    fi
  }
  `;
  for (const [existing, expected] of [
    ["", "issue create --repo"],
    ["74", "issue edit 74"],
  ] as const) {
    await writeFile(body, "Fuzzing fell from 10 to 0.\n");
    const result: SpawnSyncReturns<string> = spawnSync("bash", ["-euo", "pipefail", "-c", gh + step.run], {
      encoding: "utf8",
      env: {
        ...process.env,
        RUNNER_TEMP: dir,
        GITHUB_SERVER_URL: "https://github.com",
        GITHUB_REPOSITORY: "example/ebb",
        GITHUB_RUN_ID: "123",
        EXISTING: existing,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), expected);
    assert.match(readFileSync(body, "utf8"), /Fuzzing fell from 10 to 0[\s\S]*actions\/runs\/123/u);
  }
});
