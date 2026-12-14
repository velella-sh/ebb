import { pathToFileURL } from "node:url";
import type { RunRecord } from "./collect.js";

export interface Cadence {
  workflow: string;
  /** The run is missed when none started within this many hours. */
  everyHours: number;
  /** A workflow whose run must have finished before this one is dispatched. */
  after?: string;
}

export const cadences: Cadence[] = [
  { workflow: "importers.yml", everyHours: 8 * 24 },
  { workflow: "sources.yml", everyHours: 8 * 24 },
  { workflow: "reverify.yml", everyHours: 8 * 24 },
  { workflow: "pipeline-health.yml", everyHours: 36 },
];

export type Decision = { dispatch: true } | { dispatch: false; reason: string };

export function decide(cadence: Cadence, runs: RunRecord[], now: Date): Decision {
  const own = runs.filter((r) => r.workflow === cadence.workflow);
  const window = cadence.everyHours * 3_600_000;
  if (own.some((r) => now.getTime() - Date.parse(r.startedAt) <= window || r.status !== "completed"))
    return { dispatch: false, reason: "a run started in the window or is still running" };
  if (cadence.after) {
    const previous = runs.filter((r) => r.workflow === cadence.after);
    if (previous.some((r) => r.status !== "completed"))
      return { dispatch: false, reason: `${cadence.after} has not finished` };
  }
  return { dispatch: true };
}

/** Workflows to dispatch now. A step is never started while the step before it is still running. */
export function missed(runs: RunRecord[], now: Date, list: Cadence[] = cadences): string[] {
  return list.filter((cadence) => decide(cadence, runs, now).dispatch).map(({ workflow }) => workflow);
}

/** Usage: cadence — reads the month files and dispatches each missed pipeline once. */
export async function main(): Promise<number> {
  const { readMonths } = await import("./collect.js");
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
  const runs = await readMonths("metrics/pipeline");
  const live = (
    await promisify(execFile)("gh", ["api", `repos/${repository}/actions/runs?status=in_progress&per_page=100`])
  ).stdout;
  const running = (JSON.parse(live) as { workflow_runs: { path: string; id: number; run_started_at: string }[] })
    .workflow_runs;
  const open: RunRecord[] = running.map((r) => ({
    workflow: r.path.split("/").pop() ?? r.path,
    runId: r.id,
    attempt: 1,
    event: "unknown",
    startedAt: r.run_started_at,
    status: "in_progress",
    conclusion: null,
    durationSeconds: 0,
    url: "",
  }));
  for (const workflow of missed([...runs, ...open], new Date())) {
    await promisify(execFile)("gh", ["workflow", "run", workflow, "--repo", repository, "--ref", "main"]);
    process.stdout.write(`Dispatched ${workflow}.\n`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(`${(error as Error).message}\n`);
      process.exit(1);
    },
  );
}
