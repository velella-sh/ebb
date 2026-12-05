import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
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
