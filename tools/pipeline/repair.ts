import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { type FixExecutors, type FixRecord, applyFix, readCatalog } from "./fixes.js";
import { type FailedJob, type RerunClient, classify, ghRerunClient, planRerun } from "./rerun.js";

const exec = promisify(execFile);
const gh = async (args: string[]) => (await exec("gh", args, { maxBuffer: 16 * 1024 * 1024 })).stdout;

/** The importer a failed matrix job ran, from its job name such as `draft (go-2)`. */
export function importerOf(job: FailedJob): string | undefined {
  return /(?:^| \/ )draft \(([a-z0-9-]+)\)$/u.exec(job.name)?.[1];
}

const selectionWorkflow = (importer: string): string | undefined =>
  importer.startsWith("pypi-")
    ? "pypi-selection.yml"
    : (
        { "go-2": "go-selection.yml", "dotnet-2": "nuget-selection.yml", "php-2": "packagist-selection.yml" } as Record<
          string,
          string
        >
      )[importer];

export function ghExecutors(repository: string): FixExecutors {
  return {
    async refreshSelection(importer) {
      const workflow = selectionWorkflow(importer);
      if (!workflow) throw new Error(`No selection to refresh for ${importer}.`);
      await gh(["workflow", "run", workflow, "--repo", repository, "--ref", "main"]);
    },
    async healSources() {
      await gh(["workflow", "run", "sources.yml", "--repo", repository, "--ref", "main"]);
    },
    async resetCache(importer) {
      const caches = JSON.parse(
        await gh(["cache", "list", "--repo", repository, "--limit", "100", "--json", "id,key"]),
      ) as {
        id: number;
        key: string;
      }[];
      for (const cache of caches.filter(({ key }) => key.includes(`-${importer}-`) || key.includes(`${importer}-`)))
        await gh(["cache", "delete", String(cache.id), "--repo", repository]);
    },
    async switchOff(importer, reason) {
      const branch = `automation/switch-off-${importer}`;
      // From main, so one importer's switch never rides on another's branch.
      await exec("git", ["switch", "-C", branch, "main"]);
      const file = "tools/importers/switches.json";
      const switches = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
      const day = new Date().toISOString().slice(0, 10);
      switches[importer] = { status: "off", reason, day, failures: 0, cleanRuns: 0 };
      await writeFile(file, `${JSON.stringify(switches, null, 2)}\n`);
      await exec("git", ["add", file]);
      await exec("git", [
        "-c",
        "user.name=github-actions[bot]",
        "-c",
        "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "commit",
        "-m",
        `Switch off ${importer}: ${reason}`,
      ]);
      await exec("git", ["push", "--force-with-lease", "origin", `HEAD:refs/heads/${branch}`]);
      await gh([
        "pr",
        "create",
        "--repo",
        repository,
        "--base",
        "main",
        "--head",
        branch,
        "--title",
        `Switch off ${importer}`,
        "--body",
        `Automatic repair: ${reason}.`,
      ]);
    },
  };
}

export interface RepairResult {
  outcome: "rerun" | "fixed" | "none";
  detail: string;
  records: FixRecord[];
  /** Fixes that could not be applied; the other importers' fixes still ran. */
  errors: string[];
}

/** Each failed importer is judged alone: transient is rerun, known gets its action and a rerun, unknown is switched off. */
export async function repair(
  client: RerunClient,
  executors: FixExecutors,
  run: { workflow: string; runId: number; attempt: number },
): Promise<RepairResult> {
  const jobs = await client.failedJobs(run.runId);
  const plan = planRerun(jobs, run.attempt);
  if (plan.rerun) {
    await client.sleep(plan.delayMs);
    await client.rerunFailedJobs(run.runId);
    return { outcome: "rerun", detail: plan.reason, records: [], errors: [] };
  }
  if (run.attempt > 2) return { outcome: "none", detail: plan.reason, records: [], errors: [] };
  const catalog = await readCatalog();
  const records: FixRecord[] = [];
  const errors: string[] = [];
  // Another importer's failure must not get a transient one switched off.
  const retry = planRerun(
    jobs.filter((job) => importerOf(job) && classify(job).transient),
    run.attempt,
  );
  for (const job of jobs) {
    const importer = importerOf(job);
    if (!importer || classify(job).transient) continue;
    try {
      records.push(
        await applyFix(catalog, executors, {
          workflow: run.workflow,
          runId: run.runId,
          importer,
          message: job.message,
        }),
      );
    } catch (error) {
      errors.push(`${importer}: ${(error as Error).message}`);
    }
  }
  if (retry.rerun) await client.sleep(retry.delayMs);
  if (retry.rerun || records.some(({ action }) => action !== "switch-off")) await client.rerunFailedJobs(run.runId);
  const detail = records.map(({ importer, failure, action }) => `${importer}: ${failure} -> ${action}`);
  return {
    outcome: records.length ? "fixed" : retry.rerun ? "rerun" : "none",
    detail: [...detail, ...errors].join("; ") || plan.reason,
    records,
    errors,
  };
}

/** Usage: repair <workflow-file> <run-id> <attempt> [record-dir] */
export async function main(argv: string[]): Promise<number> {
  const [workflow, run, attempt, dir] = argv;
  if (!workflow || !Number.isSafeInteger(Number(run)) || !Number.isSafeInteger(Number(attempt)))
    throw new Error("Usage: repair <workflow> <run-id> <attempt> [record-dir]");
  const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
  const result = await repair(ghRerunClient(repository), ghExecutors(repository), {
    workflow,
    runId: Number(run),
    attempt: Number(attempt),
  });
  process.stdout.write(`${result.outcome}: ${result.detail}\n`);
  if (dir && result.records.length) {
    await mkdir(dir, { recursive: true });
    await writeFile(`${dir}/fix.json`, `${JSON.stringify(result.records, null, 2)}\n`);
  }
  return result.errors.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(`${(error as Error).message}\n`);
      process.exit(1);
    },
  );
}
