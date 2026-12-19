import assert from "node:assert/strict";
import { execFileSync, spawnSync, type SpawnSyncReturns } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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
  const latest = JSON.parse(readFileSync("metrics/scorecard/latest.json", "utf8"));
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

const script = resolve("dist/tools/scorecard/watch.js");
const fixture = resolve("tests/scorecard/fixtures/december-2026-scorecard.json");
const preload = `
import { readFileSync } from "node:fs";
globalThis.fetch = async () => new Response(readFileSync(process.env.FAKE_BODY, "utf8"), { status: Number(process.env.FAKE_STATUS ?? 200) });
`;

async function workspace() {
  const dir = await mkdtemp(join(tmpdir(), "ebb-scorecard-"));
  await writeFile(join(dir, "preload.mjs"), preload);
  await mkdir(join(dir, "metrics/scorecard"), { recursive: true });
  await mkdir(join(dir, "docs"));
  return dir;
}

function run(dir: string, args: string[], body: unknown, status = 200) {
  const bodyFile = join(dir, "body.json");
  return writeFile(bodyFile, JSON.stringify(body)).then(() => {
    const result = spawnSync(process.execPath, ["--import", join(dir, "preload.mjs"), script, ...args], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, FAKE_BODY: bodyFile, FAKE_STATUS: String(status) },
    });
    return result;
  });
}

test("scorecard CLI gate and watch modes", async () => {
  const dir = await workspace();
  try {
    const recorded = JSON.parse(await readFile(fixture, "utf8"));

    const usage = await run(dir, ["bogus"], recorded);
    assert.equal(usage.status, 1);
    assert.match(usage.stderr, /Usage: scorecard watch\.ts/);

    const http = await run(dir, ["gate"], recorded, 503);
    assert.match(http.stderr, /HTTP 503/);

    const low = await run(dir, ["gate"], recorded);
    assert.equal(low.status, 1);
    assert.match(low.stdout, /OpenSSF Scorecard 6\.2 for /);
    assert.match(low.stdout, /\w+: (unscored|\d+)/);
    assert.match(low.stderr, /below 7/);

    const fresh = { ...recorded, score: 8, date: new Date().toISOString() };
    const pass = await run(dir, ["gate"], fresh);
    assert.equal(pass.status, 0, pass.stderr);

    const noAlerts = await run(dir, ["watch"], fresh);
    assert.match(noAlerts.stderr, /alert file path/);

    const alerts = join(dir, "alerts.txt");
    await writeFile(
      join(dir, "metrics/scorecard/latest.json"),
      JSON.stringify({ ...recorded, score: 8, date: "2020-01-01T00:00:00Z" }),
    );
    await writeFile(
      join(dir, "docs/scorecard.md"),
      "# Page\n<!-- scorecard-table:start -->\nold\n<!-- scorecard-table:end -->\nfooter\n",
    );
    const watched = await run(dir, ["watch", alerts], fresh);
    assert.equal(watched.status, 0, watched.stderr);
    assert.match(await readFile(alerts, "utf8"), /outside the checked-out main history/);
    const page = await readFile(join(dir, "docs/scorecard.md"), "utf8");
    assert.match(page, /Score \*\*8\*\*/);
    assert.match(page, /footer/);
    assert.equal(JSON.parse(await readFile(join(dir, "metrics/scorecard/latest.json"), "utf8")).score, 8);

    const older = await run(dir, ["watch", alerts], { ...fresh, date: "2019-01-01T00:00:00Z" });
    assert.match(older.stderr, /older result than the committed snapshot/);

    await writeFile(join(dir, "docs/scorecard.md"), "no markers\n");
    const markers = await run(dir, ["watch", alerts], fresh);
    assert.match(markers.stderr, /markers are missing/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("release evidence requires a fresh score and a reason for each shortfall", async () => {
  const dir = await workspace();
  try {
    const recorded = JSON.parse(await readFile(fixture, "utf8"));
    const output = join(dir, "after.json");
    const args = ["after-release", recorded.date, output];
    const stale = await run(dir, args, { ...recorded, date: "2000-01-01T00:00:00Z" });
    assert.equal(stale.status, 0);
    await assert.rejects(readFile(output), { code: "ENOENT" });
    const missing = await run(dir, args, recorded);
    assert.match(missing.stderr, /reason for every check/);
    await assert.rejects(readFile(output), { code: "ENOENT" });
    const checks = recorded.checks.map((check: { score: number }) =>
      check.score < 10 ? { ...check, reason: "Fixture shortfall" } : check,
    );
    const current = await run(dir, args, { ...recorded, checks });
    assert.equal(current.status, 0, current.stderr);
    assert.deepEqual(JSON.parse(await readFile(output, "utf8")).checks, checks);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
