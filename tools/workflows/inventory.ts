import { execFile, execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { parse } from "yaml";

type Permissions = Record<string, string> | string;
type Job = { permissions?: Permissions; uses?: string; steps?: Record<string, unknown>[] };
type Workflow = { on: Record<string, unknown>; permissions: Permissions; jobs: Record<string, Job> };
type Run = { id: number; event: string; status: string; conclusion: string | null; created_at: string };

const directory = ".github/workflows";
const repository = process.argv[2];
const revision = process.argv[3];
const history = process.argv[4]
  ? (JSON.parse(readFileSync(process.argv[4], "utf8")) as {
      repository: string;
      observedAt: string;
      since: string;
      workflows: { file: string; runs: Run[] }[];
    })
  : undefined;
if (history && repository !== history.repository)
  throw new Error("The cached run history belongs to another repository.");
const cachedRuns = new Map(history?.workflows.map(({ file, runs }) => [file, runs]));
const files = revision
  ? execFileSync("git", ["ls-tree", "--name-only", `${revision}:${directory}`], { encoding: "utf8" })
      .trim()
      .split("\n")
  : readdirSync(directory);
const observedAt = new Date(history?.observedAt ?? Date.now());
const since = new Date(history?.since ?? observedAt.getTime() - 90 * 86_400_000);
const gh = promisify(execFile);

async function runsInWindow(file: string, start: Date, end: Date): Promise<Run[]> {
  const { stdout } = await gh(
    "gh",
    [
      "api",
      "--paginate",
      "-X",
      "GET",
      `repos/${repository}/actions/workflows/${file}/runs`,
      "-f",
      `created=${start.toISOString()}..${end.toISOString()}`,
      "-F",
      "per_page=100",
      "--jq",
      ".workflow_runs[] | {id,event,status,conclusion,created_at}",
    ],
    { encoding: "utf8" },
  );
  const runs = stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Run);
  if (runs.length < 1000) return runs;
  // The API caps filtered results at 1,000. Split until each interval fits.
  if (end.getTime() - start.getTime() < 2000) throw new Error(`Too many runs in one second for ${file}`);
  const middle = new Date(Math.floor((start.getTime() + end.getTime()) / 2000) * 1000);
  const newer = await runsInWindow(file, middle, end);
  const older = await runsInWindow(file, start, new Date(middle.getTime() - 1000));
  return [...newer, ...older];
}

const sequences = new Map<string, string[]>();
const workflows = files
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => {
    const path = `${directory}/${file}`;
    const contents = revision
      ? execFileSync("git", ["show", `${revision}:${path}`], { encoding: "utf8" })
      : readFileSync(path, "utf8");
    const workflow = parse(contents) as Workflow;
    const jobs = Object.fromEntries(
      Object.entries(workflow.jobs).map(([id, job]) => {
        const steps = job.steps ?? [];
        for (let index = 0; index < steps.length - 1; index++) {
          const key = JSON.stringify(steps.slice(index, index + 2));
          const locations = sequences.get(key) ?? [];
          locations.push(`${file}:${id}:${index + 1}`);
          sequences.set(key, locations);
        }
        return [id, { permissions: job.permissions ?? workflow.permissions, ...(job.uses && { uses: job.uses }) }];
      }),
    );
    return {
      file,
      triggers: workflow.on,
      permissions: workflow.permissions,
      jobs,
    };
  });
const observations = new Map<string, Run[]>();
if (repository) {
  const queue = [...workflows];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let workflow = queue.shift(); workflow; workflow = queue.shift()) {
        const cached = cachedRuns.get(workflow.file);
        const runs = cached && cached.length < 1000 ? cached : await runsInWindow(workflow.file, since, observedAt);
        observations.set(workflow.file, runs);
      }
    }),
  );
}
const duplicates = [...sequences.values()].filter((locations) => locations.length > 1);
console.log(
  JSON.stringify(
    {
      schemaVersion: "ebb.metrics.v1",
      measuredAt: repository ? observedAt.toISOString() : null,
      commit: revision ? execFileSync("git", ["rev-parse", revision], { encoding: "utf8" }).trim() : null,
      ...(repository && { repository, observedAt: observedAt.toISOString(), since: since.toISOString() }),
      ...(revision && { revision: execFileSync("git", ["rev-parse", revision], { encoding: "utf8" }).trim() }),
      workflowCount: workflows.length,
      cronCount: workflows.reduce(
        (count, workflow) =>
          count + (Array.isArray(workflow.triggers.schedule) ? workflow.triggers.schedule.length : 0),
        0,
      ),
      workflows: workflows.map((workflow) => {
        const runs = observations.get(workflow.file);
        return runs
          ? {
              ...workflow,
              runs,
              noRuns: runs.length === 0,
              everyRunFailed: runs.length > 0 && runs.every((run) => run.conclusion === "failure"),
            }
          : workflow;
      }),
      duplicates,
    },
    null,
    2,
  ).replace(
    /^( +)\{\n +"(?:id|conclusion)": [\s\S]*?^\1\}(,?)$/gm,
    (object, indent: string, comma: string) =>
      `${indent}${JSON.stringify(JSON.parse(object.trim().replace(/,$/, "")))}${comma}`,
  ),
);
