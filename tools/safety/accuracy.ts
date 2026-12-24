import { execFileSync } from "node:child_process";
import { appendFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type Report, type Row, summarize } from "../accuracy/compare.js";
import { git } from "./git.js";

export function accuracyCounts(report: Report) {
  const { counts } = summarize(report.rows);
  return { agreements: counts.agree + counts["agree at coarser precision"], disagreements: counts.differ };
}

const rowKey = ({ product, cycle, field }: Pick<Row, "product" | "cycle" | "field">) => `${product} ${cycle} ${field}`;
const agrees = (outcome: string | undefined) => outcome === "agree" || outcome === "agree at coarser precision";

/** Rows that stopped agreeing or newly differ. Totals are not compared, so a fix cannot hide a new error. */
export function accuracyRegressions(before: Row[], after: Row[], accepted: ReadonlySet<string> = new Set()) {
  const old = new Map(before.map((row) => [rowKey(row), row.outcome]));
  const now = new Map(after.map((row) => [rowKey(row), row.outcome]));
  const lost = before.filter((row) => agrees(row.outcome) && !agrees(now.get(rowKey(row))));
  const added = after.filter((row) => {
    const previous = old.get(rowKey(row));
    return row.outcome === "differ" && previous !== "differ" && !agrees(previous);
  });
  return [...lost, ...added].map(rowKey).filter((key) => !accepted.has(key));
}

export function recordedBenchmark(ref: string) {
  const files = git(["ls-tree", "--name-only", `${ref}:metrics/accuracy`]).split("\n");
  const path = files
    .filter((name) => /^20\d\d-\d\d(?:-\d\d)?\.json$/u.test(name))
    // A monthly name sorts before the dated snapshots of the same month.
    .sort((a, b) => a.replace(".json", "-00").localeCompare(b.replace(".json", "-00")))
    .at(-1);
  if (!path) throw new Error(`No recorded accuracy benchmark at ${ref}`);
  const report = JSON.parse(git(["show", `${ref}:metrics/accuracy/${path}`])) as Report;
  const snapshot = git(["show", `${ref}:metrics/accuracy/endoflife-${basename(path)}`]);
  // One file per accepted row, so two data pull requests never edit the same line.
  const names = files.includes("accepted")
    ? git(["ls-tree", "--name-only", `${ref}:metrics/accuracy/accepted`]).split("\n")
    : [];
  const accepted = new Set(
    names
      .filter((name) => name.endsWith(".json"))
      .map((name) => rowKey(JSON.parse(git(["show", `${ref}:metrics/accuracy/accepted/${name}`])) as Row)),
  );
  return { path, report, snapshot, accepted, counts: accuracyCounts(report) };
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
    const regressions = accuracyRegressions(baseline.report.rows, candidate.rows, baseline.accepted);
    const listed = regressions.map((key) => `- ${key}\n`).join("");
    if (summaryPath) await appendFile(summaryPath, `\n${result}${listed}`);
    process.stdout.write(result + listed);
    return {
      before,
      after,
      passed: regressions.length === 0,
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [ref = "HEAD"] = process.argv.slice(2);
  if (!(await checkAccuracy(ref, process.env.GITHUB_STEP_SUMMARY)).passed) process.exitCode = 1;
}
