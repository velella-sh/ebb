import { execFileSync } from "node:child_process";
import { appendFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type Report, summarize } from "../accuracy/compare.js";
import { git } from "./git.js";

export function accuracyCounts(report: Report) {
  const { counts } = summarize(report.rows);
  return { agreements: counts.agree + counts["agree at coarser precision"], disagreements: counts.differ };
}

type AccuracyCounts = ReturnType<typeof accuracyCounts>;

export function accuracyRegression(before: AccuracyCounts, after: AccuracyCounts): boolean {
  return after.agreements < before.agreements || after.disagreements > before.disagreements;
}

export function recordedBenchmark(ref: string) {
  const path = git(["ls-tree", "--name-only", `${ref}:metrics/accuracy`])
    .split("\n")
    .filter((name) => /^20\d\d-\d\d(?:-\d\d)?\.json$/u.test(name))
    .sort()
    .at(-1);
  if (!path) throw new Error(`No recorded accuracy benchmark at ${ref}`);
  const report = JSON.parse(git(["show", `${ref}:metrics/accuracy/${path}`])) as Report;
  const snapshot = git(["show", `${ref}:metrics/accuracy/endoflife-${basename(path)}`]);
  const files = git(["ls-tree", "--name-only", `${ref}:metrics/accuracy`]).split("\n");
  const baseline = files.includes("gate-baseline.json")
    ? (JSON.parse(git(["show", `${ref}:metrics/accuracy/gate-baseline.json`])) as {
        benchmark: string;
        agreements: number;
        disagreements: number;
      })
    : undefined;
  const counts =
    baseline?.benchmark === path
      ? { agreements: baseline.agreements, disagreements: baseline.disagreements }
      : accuracyCounts(report);
  if (!Object.values(counts).every((count) => Number.isSafeInteger(count) && count >= 0))
    throw new Error("Invalid recorded accuracy counts.");
  return { path, report, snapshot, counts };
}

export async function checkAccuracy(ref: string, summaryPath?: string) {
  const baseline = recordedBenchmark(ref);
  const temp = await mkdtemp(join(tmpdir(), "ebb-accuracy-"));
  try {
    const snapshot = join(temp, "snapshot.json");
    const report = join(temp, "candidate.json");
    await writeFile(snapshot, baseline.snapshot);
    // The baseline predates aliases added since it was captured. Verify its exact inventory and hashes below.
    execFileSync(process.execPath, ["dist/tools/accuracy/compare.js", snapshot, report, "--recorded"]);
    const candidate = JSON.parse(await readFile(report, "utf8")) as Report;
    if (JSON.stringify(candidate.responseHashes) !== JSON.stringify(baseline.report.responseHashes))
      throw new Error("Recorded accuracy report and upstream snapshot do not match.");
    const before = baseline.counts;
    const after = accuracyCounts(candidate);
    const result = `### Accuracy benchmark\n\n| | Agreements | Disagreements |\n| --- | ---: | ---: |\n| Baseline (${baseline.path}) | ${before.agreements} | ${before.disagreements} |\n| Candidate | ${after.agreements} | ${after.disagreements} |\n`;
    if (summaryPath) await appendFile(summaryPath, `\n${result}`);
    process.stdout.write(result);
    return {
      before,
      after,
      passed: !accuracyRegression(before, after),
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [ref = "HEAD"] = process.argv.slice(2);
  if (!(await checkAccuracy(ref, process.env.GITHUB_STEP_SUMMARY)).passed) process.exitCode = 1;
}
