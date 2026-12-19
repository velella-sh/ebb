import { metric } from "../metrics/header.ts";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const repository = "github.com/velella-sh/ebb";
const endpoint = `https://api.securityscorecards.dev/projects/${repository}`;
const week = 7 * 24 * 60 * 60 * 1_000;
const start = "<!-- scorecard-table:start -->";
const end = "<!-- scorecard-table:end -->";

interface Check {
  name: string;
  score: number;
}

interface Snapshot {
  date: string;
  commit: string;
  score: number;
  checks: Check[];
}

export function snapshotFrom(value: unknown): Snapshot {
  const result = value as {
    repo?: { name?: unknown; commit?: unknown };
    date?: unknown;
    score?: unknown;
    checks?: unknown;
  } | null;
  if (
    result?.repo?.name !== repository ||
    typeof result.repo.commit !== "string" ||
    !/^[a-f0-9]{40}$/.test(result.repo.commit) ||
    typeof result.date !== "string" ||
    !Number.isFinite(Date.parse(result.date)) ||
    typeof result.score !== "number" ||
    !Number.isFinite(result.score) ||
    result.score < 0 ||
    result.score > 10 ||
    !Array.isArray(result.checks) ||
    !result.checks.length
  ) {
    throw new Error("OpenSSF API did not return a valid result for velella-sh/ebb");
  }
  const checks = result.checks.map((check: Check | null) => {
    if (
      !check ||
      typeof check.name !== "string" ||
      !/^[A-Za-z][A-Za-z-]*$/.test(check.name) ||
      !Number.isInteger(check.score) ||
      check.score < -1 ||
      check.score > 10
    ) {
      throw new Error("OpenSSF API returned an invalid check");
    }
    return { name: check.name, score: check.score };
  });
  if (new Set(checks.map((check) => check.name)).size !== checks.length)
    throw new Error("OpenSSF API repeated a check");
  checks.sort((a, b) => a.name.localeCompare(b.name, "en"));
  return { date: result.date, commit: result.repo.commit, score: result.score, checks };
}

export function releaseFailures(snapshot: Snapshot, now: number): string[] {
  const failures: string[] = [];
  if (snapshot.checks.find((c) => c.name === "Dangerous-Workflow")?.score !== 10)
    failures.push("Dangerous-Workflow must score 10.");
  if (snapshot.score < 7) failures.push(`Published Scorecard ${snapshot.score} is below 7.`);
  const age = now - Date.parse(snapshot.date);
  if (age < 0) failures.push("The published Scorecard date is in the future.");
  if (age > week) failures.push("The published Scorecard result is older than seven days.");
  return failures;
}

export function watchFailures(snapshot: Snapshot, previous: Snapshot, behindMs: number | null): string[] {
  const failures: string[] = [];
  if (snapshot.score < 7) failures.push(`Published Scorecard ${snapshot.score} is below 7.`);
  if (behindMs === null) failures.push("The published commit is outside the checked-out main history.");
  else if (behindMs > week) failures.push("The published commit is more than seven days behind main.");
  const previousScores = new Map(previous.checks.map((check) => [check.name, check.score]));
  for (const { name, score } of snapshot.checks) {
    const before = previousScores.get(name);
    if (before !== undefined && score < before)
      failures.push(`${name} fell from ${before} to ${score === -1 ? "unscored" : score}.`);
  }
  return failures;
}

export function scorecardTable(snapshot: Snapshot): string {
  const row = (check: Check) => `| ${check.name} | ${check.score === -1 ? "—" : check.score} |`;
  return [
    start,
    `Score **${snapshot.score}** for \`${snapshot.commit.slice(0, 7)}\`, published \`${snapshot.date}\`.`,
    "",
    "| Check | Score |",
    "| --- | ---: |",
    ...snapshot.checks.map(row),
    end,
  ].join("\n");
}

export function behindMain(commit: string): number | null {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", commit, "HEAD"], { stdio: "ignore" });
    const commitDate = (ref: string) =>
      Number(execFileSync("git", ["show", "-s", "--format=%ct", ref], { encoding: "utf8" }).trim());
    return (commitDate("HEAD") - commitDate(commit)) * 1_000;
  } catch {
    return null;
  }
}

async function run(): Promise<void> {
  const mode = process.argv[2];
  if (mode !== "gate" && mode !== "watch" && mode !== "after-release")
    throw new Error("Usage: scorecard watch.ts gate | watch <alert-file> | after-release <published-at> <output>");
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`OpenSSF API returned HTTP ${response.status}`);
  const result = await response.json();
  const snapshot = snapshotFrom(result);
  console.log(`OpenSSF Scorecard ${snapshot.score} for ${snapshot.commit} (${snapshot.date})`);
  for (const { name, score } of snapshot.checks) console.log(`${name}: ${score === -1 ? "unscored" : score}`);
  if (mode === "gate") {
    const failures = releaseFailures(snapshot, Date.now());
    if (failures.length) throw new Error(failures.join("\n"));
    return;
  }
  if (mode === "after-release") {
    const publishedAt = Date.parse(process.argv[3] ?? "");
    const output = process.argv[4];
    if (!Number.isFinite(publishedAt) || !output)
      throw new Error("Expected a release publication date and output path");
    if (Date.parse(snapshot.date) < publishedAt) {
      console.log("The public Scorecard has not run since release publication. Rerun verification once it updates.");
      return;
    }
    const checks = (result as { checks: (Check & { reason?: string })[] }).checks;
    if (checks.some(({ score, reason }) => score < 10 && !reason?.trim()))
      throw new Error("Scorecard did not supply a reason for every check below 10");
    writeFileSync(output, `${JSON.stringify(metric({ ...(result as object), source: endpoint }), null, 2)}\n`);
    return;
  }
  const alerts = process.argv[3];
  if (!alerts) throw new Error("The watcher requires an alert file path");
  const metrics = "metrics/scorecard/latest.json";
  const page = "docs/scorecard.md";
  const previous = JSON.parse(readFileSync(metrics, "utf8")) as Snapshot;
  const reasons = watchFailures(snapshot, previous, behindMain(snapshot.commit));
  writeFileSync(alerts, reasons.length ? `${reasons.join("\n")}\n` : "");
  if (Date.parse(snapshot.date) < Date.parse(previous.date))
    throw new Error("OpenSSF returned an older result than the committed snapshot");
  const markdown = readFileSync(page, "utf8");
  const first = markdown.indexOf(start);
  const last = markdown.indexOf(end, first + start.length);
  if (first === -1 || last === -1) throw new Error("OpenSSF Scorecard table markers are missing");
  writeFileSync(page, markdown.slice(0, first) + scorecardTable(snapshot) + markdown.slice(last + end.length));
  writeFileSync(metrics, `${JSON.stringify(metric(snapshot), null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
