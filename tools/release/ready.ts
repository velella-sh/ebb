/** Compute release readiness from public state only. Nothing here reads a value that a person must fill in. */
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { contribution } from "../contrib/proof.js";
import { releaseFailures } from "../scorecard/watch.js";
import { compareStrictSemver, isValidStrictSemver } from "../../src/vers/semver.js";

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
  milestone: { state: string; openIssues: number; onlyReleaseCheck?: boolean } | null;
  mainChecks: { name: string; conclusion: string | null }[] | null;
  scorecard: unknown;
  apiCheckPassed: boolean | null;
  safety: { weekEnding: string; quarantines: number; importersOff: number } | null;
  precision: { baselineDisagreements: number; candidateDisagreements: number } | null;
  recoveryProof: RecoveryProof | null;
  publicEvidence?: Condition[];
  closedEpics: number[];
  keys: AcceptanceKey[];
}

export interface RecoveryProof {
  transient: { failedRun?: string; recoveredAttempt?: number; finalConclusion?: string };
  known: { failedRun?: string; recoveredAttempt?: number; finalConclusion?: string };
  comparison: { matches?: boolean; summaryRun?: string };
}

/** Gates are bounded below by the release that introduced them, so later versions never skip one. */
export const newerThan = (version: string, floor: string): boolean =>
  isValidStrictSemver(version) && compareStrictSemver(version, floor) > 0;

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
    checks: Array.isArray(value.checks) ? value.checks.filter(Boolean) : [],
  };
  const failures = releaseFailures(snapshot, now);
  return {
    id: "scorecard",
    ok: failures.length === 0,
    detail: failures.length ? failures.join(" ") : `Scorecard ${snapshot.score} is at least 7.`,
  };
}

const checks = new Map([
  ["0.2.6", 2370],
  ["0.2.7", 2446],
  ["0.2.8", 2499],
  ["0.2.9", 2556],
  ["0.2.10", 2608],
  ["0.3.0", 2648],
]);
const coverageRoadmap = [2516, 2517, 2518, 2519, 2520, 2521, 2522, 2523, 2524, 2525];
const sunsetRoadmap = [2568, 2569, 2570, 2571, 2572, 2573, 2574, 2575, 2576, 2577];
const depthRoadmap = [2463, 2464, 2465, 2466, 2467, 2468, 2469, 2470, 2471];
const roadmap = [2418, 2421, 2424, 2427, 2430, 2433, 2436, 2439, 2442, 2445];
const outsideCases = new Map([
  [2295, { key: "contrib-merge-8", issue: 2312 }],
  [2297, { key: "issue-to-rule-7", issue: 2454 }],
  [2303, { key: "repo-autopilot-7", issue: 2453 }],
]);

export function evaluate(input: ReadinessInput): ReadinessReport {
  const { milestone, mainChecks, safety, precision } = input;
  const conditions: Condition[] = [];

  const previous = input.version === "0.2.6";
  const current = input.version === "0.2.7";
  const depth = input.version === "0.2.8";
  const coverage = input.version === "0.2.9";
  const sunsets = input.version === "0.2.10";
  const evidenceResolution = input.version === "0.3.0";
  const issue = checks.get(input.version);
  const candidate = issue !== undefined;
  if (candidate && milestone?.state === "open" && milestone.openIssues === 1 && milestone.onlyReleaseCheck) {
    conditions.push({
      id: "roadmap",
      ok: true,
      detail: `Only release verification #${issue} remains open.`,
    });
  } else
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

  if (candidate || newerThan(input.version, "0.3.0")) {
    const ci = mainChecks?.find((c) => c.name === "check (node 24)" && c.conclusion === "success");
    conditions.push({
      id: "npm-check",
      ok: !!ci,
      detail: ci ? "Node 24 check passed on main." : "Missing successful Node 24 check on main.",
    });
    if (previous)
      conditions.push(
        input.publicEvidence?.find((c) => c.id === "milestone-debt-6") ??
          missing("milestone-debt-6", "The 0.2.1 milestone"),
      );
  }
  if (depth)
    conditions.push(
      input.publicEvidence?.find((c) => c.id === "owner-decision") ??
        missing("owner-decision", "The depth-first decision"),
    );
  if (input.version === "0.2.11") {
    for (const { key: id } of outsideCases.values()) {
      conditions.push(input.publicEvidence?.find((c) => c.id === id) ?? missing(id, "Public evidence for " + id));
    }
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
    const counts = [
      ...(safety.quarantines > 0 ? [`${safety.quarantines} quarantines`] : []),
      ...(safety.importersOff > 0 ? [`${safety.importersOff} importers switched off`] : []),
    ];
    // Owner decisions for 0.3.1 and 0.3.2 only: the counts are reported and do not block. Remove with #2914.
    const accepted = input.version === "0.3.1" || input.version === "0.3.2" ? counts : [];
    const problems = [
      ...(accepted.length ? [] : counts),
      ...(!Number.isFinite(age) || age > 14 * day ? ["a summary older than 14 days"] : []),
    ];
    conditions.push({
      id: "safety-checks",
      ok: problems.length === 0,
      detail: problems.length
        ? `Safety summary shows ${problems.join(", ")}.`
        : accepted.length
          ? `Accepted for ${input.version} (#2914): ${accepted.join(", ")}.`
          : "Safety checks are green.",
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
    const deferral = candidate ? outsideCases.get(k.epic) : undefined;
    if (deferral?.key === k.key)
      return {
        epic: k.epic,
        key: k.key,
        status: "deferred",
        reason: `Approved in #${issue} for ${previous ? "0.2.7" : current ? "0.2.8" : depth ? "0.2.9" : coverage ? "0.2.10" : "0.2.11"}. Tracked in #${deferral.issue}.`,
      };
    const evidence = conditions.find((c) => c.id === k.key);
    if (evidence && !evidence.ok) return { epic: k.epic, key: k.key, status: "deferred", reason: evidence.detail };
    if (!closed.has(k.epic)) return { epic: k.epic, key: k.key, status: "deferred", reason: "Epic is not closed." };
    if (!k.run?.length)
      return { epic: k.epic, key: k.key, status: "deferred", reason: "No runnable check is defined." };
    const reason = k.fixtureRun
      ? `Epic is closed and the key can run. [Fixture CI run](${k.fixtureRun}).`
      : "Epic is closed and the key can run.";
    return { epic: k.epic, key: k.key, status: "usable", reason };
  });

  if (candidate || input.version === "0.2.11") {
    const required = previous
      ? Array.from({ length: 10 }, (_, i) => 2295 + i)
      : evidenceResolution
        ? [
            2610, 2611, 2612, 2613, 2614, 2615, 2616, 2617, 2618, 2619, 2620, 2621, 2622, 2623, 2624, 2625, 2626, 2627,
            2628, 2629, 2630, 2631, 2632, 2633, 2634, 2635, 2636, 2639,
          ]
        : [
            ...outsideCases.keys(),
            ...(current ? roadmap : depth ? depthRoadmap : coverage ? coverageRoadmap : sunsets ? sunsetRoadmap : []),
            ...(candidate ? [2296] : []),
          ];
    const pending = required.filter((id) => {
      const row = epics.find((e) => e.epic === id);
      const followUp = outsideCases.get(id);
      if (followUp) return row?.key !== followUp.key || (!candidate && row.status !== "usable");
      return row?.status !== "usable";
    });
    conditions.push({
      id: "acceptance",
      ok: !pending.length,
      detail: pending.length
        ? "Pending epics " + pending.join(", ")
        : evidenceResolution
          ? "Evidence resolution, support context, lifecycle consequences, support optimizer, upgrade paths, Python, JavaScript, database driver, Kubernetes, npm version depth, PyPI yanked, Cargo yanked, NuGet version history, Debian support depth, Ubuntu ESM tier, RHEL Application Streams, Lambda consequence, Alpine branch, managed database depth, serverless lifecycle, Hackage deprecation, Hex retirement, Bioconductor lifecycle, managed Kubernetes depth and Maven relocation, web API removal, decision diff compatibility acceptance and main CI required."
          : sunsets
            ? "Ten cases and main CI required. Three approved deferrals to 0.2.11."
            : coverage
              ? "Ten cases and main CI required. Three approved deferrals to 0.2.10."
              : depth
                ? "Nine cases and main CI required. Three approved deferrals to 0.2.9."
                : current
                  ? "Ten cases and main CI required. Three approved deferrals to 0.2.8."
                  : previous
                    ? "Seven cases required. Three approved deferrals to 0.2.7."
                    : "All three deferred cases are available.",
    });
  }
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
  const version = milestoneTitle.replace(/^v/, "");
  const allKeys = (JSON.parse(readFileSync("tools/release/acceptance.json", "utf8")) as { keys: AcceptanceKey[] }).keys;
  const keys = allKeys.filter((k) => {
    if (version === "0.2.6") return k.epic >= 2295 && k.epic <= 2304;
    if (version === "0.2.7") return roadmap.includes(k.epic) || outsideCases.has(k.epic) || k.epic === 2296;
    if (version === "0.2.8") return depthRoadmap.includes(k.epic) || outsideCases.has(k.epic) || k.epic === 2296;
    if (version === "0.2.9") return coverageRoadmap.includes(k.epic) || outsideCases.has(k.epic) || k.epic === 2296;
    if (version === "0.2.10") return sunsetRoadmap.includes(k.epic) || outsideCases.has(k.epic) || k.epic === 2296;
    if (version === "0.3.0")
      return [
        2610, 2611, 2612, 2613, 2614, 2615, 2616, 2617, 2618, 2619, 2620, 2621, 2622, 2623, 2624, 2625, 2626, 2627,
        2628, 2629, 2630, 2631, 2632, 2633, 2634, 2635, 2636, 2639,
      ].includes(k.epic);
    if (outsideCases.has(k.epic)) return version === "0.2.11";
    return k.epic < 2295 || k.epic === 2298 || k.epic === 2299;
  });
  const publicEvidence: Condition[] = [];
  if (version === "0.2.8") {
    const decision = attempt(() => readFileSync("DECISIONS.md", "utf8"));
    const ok = [
      "## Depth-first roadmap review",
      "**Owner decision,",
      "Keep improving existing coverage",
      "(docs/depth-review.md)",
      "(metrics/milestones/0.2.8.json)",
      "(metrics/precision/false-positive-hunt.md)",
      "/issues/2498)",
    ].every((part) => decision?.includes(part));
    publicEvidence.push({
      id: "owner-decision",
      ok,
      detail: ok
        ? "DECISIONS.md#depth-first-roadmap-review records #2498 and its evidence."
        : "Missing owner decision or evidence links for #2498.",
    });
  }
  if (version === "0.2.11") {
    for (const [kind, id] of [
      ["first", "contrib-merge-8"],
      ["issues", "issue-to-rule-7"],
    ] as const) {
      const proof = attempt(() => contribution(kind));
      publicEvidence.push({
        id,
        ok: !!proof,
        detail: proof
          ? proof.pull + " " + proof.ruleId
          : "Waiting for verified outside evidence in metrics/contrib/" + kind + ".json.",
      });
    }
  }
  if (version === "0.2.6" || version === "0.2.11") {
    const [path, id] =
      version === "0.2.6"
        ? (["milestones/6", "milestone-debt-6"] as const)
        : (["issues/2453", "repo-autopilot-7"] as const);
    const closed = attempt(() => (gh("api", `repos/${repository}/${path}`) as { state: string }).state) === "closed";
    publicEvidence.push({ id, ok: closed, detail: path + (closed ? " is closed." : " has no confirmed closure.") });
  }
  const milestone = attempt(() => {
    const all = gh("api", `repos/${repository}/milestones?state=all&per_page=100`) as {
      number: number;
      title: string;
      state: string;
      open_issues: number;
    }[];
    const found = all.find((m) => m.title === milestoneTitle);
    if (!found) return null;
    const onlyReleaseCheck =
      checks.has(version) &&
      found.open_issues === 1 &&
      (gh("api", `repos/${repository}/issues?milestone=${found.number}&state=open`) as { number: number }[])[0]
        ?.number === checks.get(version);
    return { state: found.state, openIssues: found.open_issues, onlyReleaseCheck };
  });
  const mainChecks = attempt(() => {
    const head = gh("api", `repos/${repository}/commits/main`) as { sha: string };
    type Check = { html_url: string; name: string; conclusion: string | null };
    const pages = <T>(path: string) =>
      gh("api", `repos/${repository}/${path}&per_page=100`, "--paginate", "--slurp") as T[];
    const runs = pages<{ check_runs: Check[] }>(`commits/${head.sha}/check-runs?filter=latest`).flatMap(
      (page) => page.check_runs,
    );
    const current = process.env.GITHUB_RUN_ID;
    const checks = runs.filter((r) => !current || !r.html_url.includes("/actions/runs/" + current + "/"));
    // A burst of issue workflows can evict even the entire push from the commit checks API.
    // Also read the main push directly, including its CI jobs, on the very same SHA.
    type Run = { id: number; path: string; name: string; conclusion: string | null };
    const pushes = pages<{ workflow_runs: Run[] }>(`actions/runs?event=push&branch=main&head_sha=${head.sha}`)
      .flatMap((page) => page.workflow_runs)
      .filter((run) => String(run.id) !== current);
    const ci = pushes.find((run) => run.path === ".github/workflows/ci.yml");
    if (!ci) throw Error("Missing main CI workflow for " + head.sha);
    const jobs = pages<{ jobs: Check[] }>(`actions/runs/${ci.id}/jobs?filter=latest`).flatMap((page) => page.jobs);
    return [...checks, ...pushes, ...jobs];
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
    publicEvidence,
    closedEpics,
    keys,
  };
}

export function coverageTotals(lcov: string) {
  const totals = { LF: 0, LH: 0, BRF: 0, BRH: 0 };
  for (const line of lcov.split("\n")) {
    const match = /^(LF|LH|BRF|BRH):(\d+)$/.exec(line);
    if (match) totals[match[1] as keyof typeof totals] += Number(match[2]);
  }
  if (!totals.LF || !totals.BRF || totals.LH > totals.LF || totals.BRH > totals.BRF) throw Error("Invalid CI coverage");
  return totals;
}

export function checkEvidence(key: string, repository: string, revision = "HEAD") {
  if (key === "milestone-debt-6") {
    const milestone = gh("api", `repos/${repository}/milestones/6`) as { state: string; title: string };
    if (milestone.title !== "0.2.1" || milestone.state !== "closed") throw Error("0.2.1 is not closed");
    return milestone.title + " closed";
  }
  if (key !== "tests-tidy-6") throw Error("Unknown release evidence key");
  const commit = execFileSync("git", ["rev-parse", revision], { encoding: "utf8" }).trim();
  const runs = (workflow: string) =>
    gh(
      "run",
      "list",
      "--repo",
      repository,
      "--workflow",
      workflow,
      "--branch",
      "main",
      "--event",
      "push",
      "--commit",
      commit,
      "--status",
      "success",
      "--json",
      "databaseId",
    ) as { databaseId: number }[];
  const id = runs("ci.yml")[0]?.databaseId;
  const requireSite = newerThan(JSON.parse(readFileSync("package.json", "utf8")).version, "0.2.7");
  const site = requireSite ? runs("deploy-site.yml")[0]?.databaseId : undefined;
  if (requireSite && !site) throw Error("No successful site and API deployment for " + commit);
  if (!id) throw Error("No successful main CI run for " + commit);
  const dir = mkdtempSync(join(tmpdir(), "ebb-ci-"));
  try {
    execFileSync("gh", [
      "run",
      "download",
      String(id),
      "--repo",
      repository,
      "-n",
      "after-tidy",
      "-n",
      "module-coverage",
      "-D",
      dir,
    ]);
    const { mainCI } = JSON.parse(readFileSync(join(dir, "after-tidy/after-tidy.json"), "utf8"));
    if (mainCI?.commit !== commit || !(mainCI.node24CheckStepSeconds > 0))
      throw Error("Missing main timing for " + commit);
    return JSON.stringify({
      mainCI,
      site: site ? `https://github.com/${repository}/actions/runs/${site}` : undefined,
      coverage: coverageTotals(readFileSync(join(dir, "module-coverage/lcov.info"), "utf8")),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main(args: string[]): Promise<void> {
  const [milestone, out] = args;
  if (!milestone || !out) throw new Error("Usage: ready.ts <milestone-title> <report-file>");
  const repository = process.env["GITHUB_REPOSITORY"] ?? "velella-sh/ebb";
  if (milestone === "--evidence") {
    console.log(checkEvidence(out, repository));
    return;
  }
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
