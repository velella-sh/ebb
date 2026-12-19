/** Compute release readiness from public state only. Nothing here reads a value that a person must fill in. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { releaseFailures } from "../scorecard/watch.js";

export interface AcceptanceKey {
  key: string;
  epic: number;
  /** Command that runs the key against the candidate. Absent until the epic ships one. */
  run?: string[];
  /** Public CI evidence for a fixture that must be rejected. */
  fixtureRun?: string;
}

export interface Condition {
  id: string;
  ok: boolean;
  detail: string;
}

export interface EpicRow {
  epic: number;
  key: string;
  status: "usable" | "deferred";
  reason: string;
}

export interface ReadinessReport {
  ready: boolean;
  version: string;
  conditions: Condition[];
  epics: EpicRow[];
}

/** Raw facts; `null` means the fact could not be read, which never counts as passing. */
export interface ReadinessInput {
  version: string;
  now: number;
  milestone: { state: string; openIssues: number } | null;
  mainChecks: { name: string; conclusion: string | null }[] | null;
  scorecard: unknown;
  apiCheckPassed: boolean | null;
  safety: { weekEnding: string; quarantines: number; importersOff: number } | null;
  precision: { baselineDisagreements: number; candidateDisagreements: number } | null;
  recoveryProof: RecoveryProof | null;
  closedEpics: number[];
  keys: AcceptanceKey[];
}

export interface RecoveryProof {
  transient: { failedRun?: string; recoveredAttempt?: number; finalConclusion?: string };
  known: { failedRun?: string; recoveredAttempt?: number; finalConclusion?: string };
  comparison: { matches?: boolean; summaryRun?: string };
}

const day = 24 * 60 * 60 * 1_000;
const missing = (id: string, what: string): Condition => ({ id, ok: false, detail: `${what} could not be read.` });

function scorecardCondition(raw: unknown, now: number): Condition {
  if (raw === null || raw === undefined) return missing("scorecard", "The published Scorecard result");
  const value = raw as { score?: unknown; date?: unknown; commit?: unknown; checks?: unknown };
  if (typeof value.score !== "number" || typeof value.date !== "string" || !Number.isFinite(Date.parse(value.date)))
    return { id: "scorecard", ok: false, detail: "The recorded Scorecard result is not valid." };
  const snapshot = {
    score: value.score,
    date: value.date,
    commit: typeof value.commit === "string" ? value.commit : "",
    checks: [],
  };
  const failures = releaseFailures(snapshot, now);
  return {
    id: "scorecard",
    ok: failures.length === 0,
    detail: failures.length ? failures.join(" ") : `Scorecard ${snapshot.score} is at least 7.`,
  };
}

export function evaluate(input: ReadinessInput): ReadinessReport {
  const { milestone, mainChecks, safety, precision } = input;
  const conditions: Condition[] = [];

  conditions.push(
    milestone === null
      ? missing("milestone-closed", "The milestone")
      : {
          id: "milestone-closed",
          ok: milestone.state === "closed" && milestone.openIssues === 0,
          detail:
            milestone.state === "closed"
              ? "The milestone is closed."
              : `The milestone is ${milestone.state} with ${milestone.openIssues} open issues.`,
        },
  );

  if (mainChecks === null || mainChecks.length === 0) conditions.push(missing("main-green", "The checks on main"));
  else {
    const bad = mainChecks.filter((c) => !["success", "skipped", "neutral"].includes(c.conclusion ?? ""));
    conditions.push({
      id: "main-green",
      ok: bad.length === 0,
      detail: bad.length ? `Not green on main: ${bad.map((c) => c.name).join(", ")}.` : "Every check on main is green.",
    });
  }

  conditions.push(scorecardCondition(input.scorecard, input.now));

  conditions.push(
    input.apiCheckPassed === null
      ? missing("no-breaking-change", "The public API check")
      : {
          id: "no-breaking-change",
          ok: input.apiCheckPassed,
          detail: input.apiCheckPassed
            ? "No unannounced breaking contract change."
            : "The public API check reports a change that is not announced.",
        },
  );

  if (safety === null) conditions.push(missing("safety-checks", "The safety summary"));
  else {
    const age = input.now - Date.parse(`${safety.weekEnding}T00:00:00Z`);
    const problems = [
      ...(safety.quarantines > 0 ? [`${safety.quarantines} quarantines`] : []),
      ...(safety.importersOff > 0 ? [`${safety.importersOff} importers switched off`] : []),
      ...(!Number.isFinite(age) || age > 14 * day ? ["a summary older than 14 days"] : []),
    ];
    conditions.push({
      id: "safety-checks",
      ok: problems.length === 0,
      detail: problems.length ? `Safety summary shows ${problems.join(", ")}.` : "Safety checks are green.",
    });
  }

  if (precision === null) conditions.push(missing("precision-gates", "The precision comparison"));
  else {
    const ok = precision.candidateDisagreements <= precision.baselineDisagreements;
    conditions.push({
      id: "precision-gates",
      ok,
      detail: ok
        ? `Candidate disagreements (${precision.candidateDisagreements}) do not exceed the baseline (${precision.baselineDisagreements}).`
        : `Candidate disagreements (${precision.candidateDisagreements}) exceed the baseline (${precision.baselineDisagreements}).`,
    });
  }

  const proof = input.recoveryProof;
  if (proof === null) conditions.push(missing("recovery-proof", "The recovery proof"));
  else {
    const recovered = (r: RecoveryProof["transient"]) =>
      typeof r.failedRun === "string" && (r.recoveredAttempt ?? 0) >= 2 && r.finalConclusion === "success";
    const ok = recovered(proof.transient) && recovered(proof.known) && proof.comparison.matches === true;
    conditions.push({
      id: "recovery-proof",
      ok,
      detail: ok
        ? "Both forced failures recovered without a manual step and the summary matches the metrics."
        : "The recovery proof is missing a run link, a recovery or a matching comparison.",
    });
  }

  const closed = new Set(input.closedEpics);
  const epics: EpicRow[] = input.keys.map((k) => {
    if (!closed.has(k.epic)) return { epic: k.epic, key: k.key, status: "deferred", reason: "Epic is not closed." };
    if (!k.run?.length)
      return { epic: k.epic, key: k.key, status: "deferred", reason: "No runnable check is defined." };
    const reason = k.fixtureRun
      ? `Epic is closed and the key can run. [Fixture CI run](${k.fixtureRun}).`
      : "Epic is closed and the key can run.";
    return { epic: k.epic, key: k.key, status: "usable", reason };
  });

  return { ready: conditions.every((c) => c.ok), version: input.version, conditions, epics };
}

export function renderReport(report: ReadinessReport): string {
  const mark = (ok: boolean) => (ok ? "pass" : "FAIL");
  return [
    `# Release readiness for ${report.version}`,
    "",
    `Result: **${report.ready ? "ready" : "not ready"}**`,
    "",
    "| Condition | Result | Detail |",
    "| --- | --- | --- |",
    ...report.conditions.map((c) => `| ${c.id} | ${mark(c.ok)} | ${c.detail} |`),
    "",
    "| Epic | Acceptance key | Status | Reason |",
    "| --- | --- | --- | --- |",
    ...report.epics.map((e) => `| #${e.epic} | \`${e.key}\` | ${e.status} | ${e.reason} |`),
    "",
  ].join("\n");
}

const gh = (...args: string[]): unknown =>
  JSON.parse(execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
const attempt = <T>(read: () => T): T | null => {
  try {
    return read();
  } catch {
    return null;
  }
};

/** Read the public facts for the next patch version. */
export function collect(now: number, milestoneTitle: string, repository: string): ReadinessInput {
  const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
  const keys = (JSON.parse(readFileSync("tools/release/acceptance.json", "utf8")) as { keys: AcceptanceKey[] }).keys;
  const milestone = attempt(() => {
    const all = gh("api", `repos/${repository}/milestones?state=all&per_page=100`) as {
      title: string;
      state: string;
      open_issues: number;
    }[];
    const found = all.find((m) => m.title === milestoneTitle);
    return found ? { state: found.state, openIssues: found.open_issues } : null;
  });
  const mainChecks = attempt(() => {
    const head = gh("api", `repos/${repository}/commits/main`) as { sha: string };
    const runs = gh("api", `repos/${repository}/commits/${head.sha}/check-runs?per_page=100`) as {
      check_runs: { name: string; conclusion: string | null }[];
    };
    return runs.check_runs;
  });
  const scorecard = attempt(() => JSON.parse(readFileSync("metrics/scorecard/latest.json", "utf8")) as unknown);
  const apiCheckPassed = attempt(() => {
    execFileSync("npm", ["run", "api:check", "--silent"], { stdio: "ignore" });
    return true;
  });
  const safety = attempt(() => JSON.parse(readFileSync("metrics/safety/summary.json", "utf8")));
  const recoveryProof = attempt(() => JSON.parse(readFileSync("metrics/pipeline/recovery-proof.json", "utf8")));
  const closedEpics = keys.flatMap((k) => {
    const state = attempt(() => (gh("api", `repos/${repository}/issues/${k.epic}`) as { state: string }).state);
    return state === "closed" ? [k.epic] : [];
  });
  return {
    version,
    now,
    milestone,
    mainChecks,
    scorecard,
    apiCheckPassed: apiCheckPassed === true ? true : false,
    safety,
    precision: safety,
    recoveryProof,
    closedEpics,
    keys,
  };
}

async function main(args: string[]): Promise<void> {
  const [milestone, out] = args;
  if (!milestone || !out) throw new Error("Usage: ready.ts <milestone-title> <report-file>");
  const repository = process.env["GITHUB_REPOSITORY"] ?? "velella-sh/ebb";
  const report = evaluate(collect(Date.now(), milestone, repository));
  writeFileSync(out, renderReport(report));
  writeFileSync(`${out}.json`, `${JSON.stringify(report, null, 2)}\n`);
  if (!report.ready) {
    for (const c of report.conditions.filter((x) => !x.ok)) console.error(`${c.id}: ${c.detail}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
