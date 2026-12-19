import { metric, metricItems } from "../metrics/header.js";
import { execFile } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { FixRecord } from "./fixes.js";
import { type ImporterRunSummary, validateSummary } from "../importers/kit/summary.js";

const run = promisify(execFile);

/** One attempt of one scheduled run. No logs are stored. */
export interface RunRecord {
  workflow: string;
  runId: number;
  attempt: number;
  event: string;
  startedAt: string;
  status: string;
  conclusion: string | null;
  durationSeconds: number;
  url: string;
  importers?: ImporterRunSummary[];
}

export interface MonthFile {
  month: string;
  runs: RunRecord[];
}

interface ApiRun {
  id?: unknown;
  run_attempt?: unknown;
  event?: unknown;
  run_started_at?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  status?: unknown;
  conclusion?: unknown;
  html_url?: unknown;
}

const scheduled = new Set(["schedule", "workflow_dispatch", "workflow_call"]);

export function normalizeRun(workflow: string, api: ApiRun, summaries: unknown[] = []): RunRecord | undefined {
  if (typeof api.event !== "string" || !scheduled.has(api.event)) return undefined;
  const started = api.run_started_at ?? api.created_at;
  if (
    !Number.isSafeInteger(api.id) ||
    typeof started !== "string" ||
    typeof api.updated_at !== "string" ||
    typeof api.status !== "string" ||
    typeof api.html_url !== "string"
  )
    throw new Error(`Run of ${workflow} has an unexpected shape.`);
  const duration = (Date.parse(api.updated_at) - Date.parse(started)) / 1_000;
  if (!Number.isFinite(duration)) throw new Error(`Run of ${workflow} has an invalid time.`);
  return {
    workflow,
    runId: api.id as number,
    attempt: Number.isSafeInteger(api.run_attempt) ? (api.run_attempt as number) : 1,
    event: api.event,
    startedAt: new Date(started).toISOString(),
    status: api.status,
    conclusion: typeof api.conclusion === "string" ? api.conclusion : null,
    durationSeconds: Math.max(0, Math.round(duration)),
    url: api.html_url,
    ...(summaries.length ? { importers: summaries.map(validateSummary) } : {}),
  };
}

/** Merges new records into a month. A newer record for the same run and attempt replaces the old one. */
export function mergeMonth(existing: MonthFile | undefined, month: string, records: RunRecord[]): MonthFile {
  const byKey = new Map<string, RunRecord>();
  for (const record of [...(existing?.runs ?? []), ...records.filter((r) => r.startedAt.startsWith(month))])
    byKey.set(`${record.workflow}#${record.runId}#${record.attempt}`, record);
  const runs = [...byKey.values()].sort(
    (a, b) => a.startedAt.localeCompare(b.startedAt) || a.workflow.localeCompare(b.workflow) || a.runId - b.runId,
  );
  return { month, runs };
}

export interface CollectClient {
  /** Lists the runs of a workflow file created on or after `since` (YYYY-MM-DD). */
  listRuns(workflow: string, since: string): Promise<ApiRun[]>;
  /** The importer summaries uploaded by a run, one per importer in its matrix. */
  importerSummaries(runId: number): Promise<unknown[]>;
}

/** Every workflow file in the repository is in the inventory. */
export async function inventory(dir = ".github/workflows"): Promise<string[]> {
  return (await readdir(dir)).filter((name) => /\.ya?ml$/u.test(name)).sort();
}

export async function collect(client: CollectClient, workflows: string[], since: string): Promise<RunRecord[]> {
  const records: RunRecord[] = [];
  for (const workflow of workflows) {
    for (const api of await client.listRuns(workflow, since)) {
      if (api.status !== "completed" && api.status !== "in_progress" && api.status !== "queued") continue;
      const summaries = api.status === "completed" ? await client.importerSummaries(api.id as number) : [];
      const record = normalizeRun(workflow, api, summaries);
      if (record) records.push(record);
    }
  }
  return records;
}

export async function writeMonths(dir: string, records: RunRecord[]): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const written: string[] = [];
  for (const month of [...new Set(records.map((r) => r.startedAt.slice(0, 7)))].sort()) {
    const path = join(dir, `${month}.json`);
    const existing = await readFile(path, "utf8").then(
      (text) => JSON.parse(text) as MonthFile,
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      },
    );
    await writeFile(path, `${JSON.stringify(metric(mergeMonth(existing, month, records)), null, 2)}\n`);
    written.push(path);
  }
  return written;
}

export async function readMonths(dir: string): Promise<RunRecord[]> {
  const names = (await readdir(dir)).filter((name) => /^\d{4}-\d{2}\.json$/u.test(name)).sort();
  return (await Promise.all(names.map((name) => readFile(join(dir, name), "utf8")))).flatMap(
    (text) => (JSON.parse(text) as MonthFile).runs,
  );
}

async function gh(args: string[]): Promise<string> {
  return (await run("gh", args, { maxBuffer: 64 * 1024 * 1024 })).stdout;
}

export function ghClient(repository: string): CollectClient {
  return {
    async listRuns(workflow, since) {
      const out = await gh([
        "api",
        "--paginate",
        "--slurp",
        `repos/${repository}/actions/workflows/${workflow}/runs?created=>=${since}&per_page=100`,
      ]);
      return (JSON.parse(out) as { workflow_runs: ApiRun[] }[]).flatMap((page) => page.workflow_runs);
    },
    async importerSummaries(runId) {
      const out = await gh(["api", `repos/${repository}/actions/runs/${runId}/artifacts?per_page=100`]);
      const artifacts = (JSON.parse(out) as { artifacts: { name: string; id: number; expired: boolean }[] }).artifacts;
      const found = artifacts.filter((a) => a.name.startsWith("ebb-importer-summary-") && !a.expired);
      const summaries: unknown[] = [];
      for (const artifact of found) {
        // The artifact is a zip holding one summary file; unzip -p streams it without writing a log or body to disk.
        const { stdout } = await run(
          "bash",
          [
            "-c",
            'gh api "repos/$REPO/actions/artifacts/$ID/zip" > "$TMPZIP" && unzip -p "$TMPZIP" importer-summary.json; rm -f "$TMPZIP"',
          ],
          {
            env: {
              ...process.env,
              REPO: repository,
              ID: String(artifact.id),
              TMPZIP: `${process.env.RUNNER_TEMP ?? "/tmp"}/ebb-summary-${artifact.id}.zip`,
            },
          },
        );
        summaries.push(JSON.parse(stdout));
      }
      return summaries;
    },
  };
}

/** Downloads the fix records that repair jobs uploaded and merges them into fixes.json without duplicates. */
export async function collectFixes(repository: string, path = "metrics/pipeline/fixes.json"): Promise<number> {
  const out = await gh(["api", `repos/${repository}/actions/artifacts?per_page=100`]);
  const found = (JSON.parse(out) as { artifacts: { name: string; id: number; expired: boolean }[] }).artifacts.filter(
    (a) => a.name.startsWith("ebb-pipeline-fix-") && !a.expired,
  );
  const existing = await readFile(path, "utf8").then(
    (text) => metricItems(text) as FixRecord[],
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return [] as FixRecord[];
    },
  );
  const seen = new Set(existing.map((f) => `${f.runId}#${f.importer}#${f.action}`));
  const added: FixRecord[] = [];
  for (const artifact of found) {
    const { stdout } = await run(
      "bash",
      [
        "-c",
        'gh api "repos/$REPO/actions/artifacts/$ID/zip" > "$TMPZIP" && unzip -p "$TMPZIP" fix.json; rm -f "$TMPZIP"',
      ],
      {
        env: {
          ...process.env,
          REPO: repository,
          ID: String(artifact.id),
          TMPZIP: `${process.env.RUNNER_TEMP ?? "/tmp"}/ebb-fix-${artifact.id}.zip`,
        },
      },
    );
    for (const record of JSON.parse(stdout) as FixRecord[]) {
      const key = `${record.runId}#${record.importer}#${record.action}`;
      if (!seen.has(key)) {
        seen.add(key);
        added.push(record);
      }
    }
  }
  if (added.length) await writeFile(path, `${JSON.stringify(metric([...existing, ...added]), null, 2)}\n`);
  return added.length;
}

export async function main(argv: string[]): Promise<number> {
  const days = Number(argv[0] ?? 2);
  const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const records = await collect(ghClient(repository), await inventory(), since);
  const written = await writeMonths("metrics/pipeline", records);
  const fixes = await collectFixes(repository);
  process.stdout.write(`Recorded ${fixes} automatic fixes.\n`);
  process.stdout.write(`Recorded ${records.length} runs in ${written.join(", ") || "no files"}.\n`);
  return 0;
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
