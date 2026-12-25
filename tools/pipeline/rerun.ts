import { execFile } from "node:child_process";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

export const maxReruns = 2;
const rerunDelayMs = 5 * 60_000;

export interface FailedJob {
  name: string;
  /** The first failing step's name, and the error line it ended with. */
  step: string;
  message: string;
}

/** Jobs and steps that decide correctness. Their failures are findings, never reruns. */
const deterministic = /\b(tests?|gates?|safety|lint|schema|verify|quarantine|validate|check-rules)\b/iu;

const transient: { reason: string; pattern: RegExp }[] = [
  {
    reason: "network error",
    pattern:
      /\b(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EPIPE)\b|fetch failed|socket hang up|network (?:is )?unreachable|TLS handshake timeout/iu,
  },
  {
    reason: "source rate limit",
    pattern: /\b(?:HTTP|status|returned|error)\s*:?\s*429\b|too many requests|rate limit exceeded/iu,
  },
  {
    reason: "source server error",
    pattern: /\b(?:HTTP|status|returned|error)\s*:?\s*5\d\d\b|bad gateway|service unavailable|gateway time-?out/iu,
  },
  {
    reason: "runner failure",
    pattern:
      /runner has received a shutdown signal|lost communication with the server|runner (?:is )?(?:no longer|unavailable)|The operation was canceled\.?$/iu,
  },
];

export type Classification = { transient: true; reason: string } | { transient: false; reason: string };

/** A failure is transient only by its signature, and never when it comes from tests, gates or the safety checks. */
export function classify(job: FailedJob): Classification {
  if (deterministic.test(job.name) || deterministic.test(job.step))
    return { transient: false, reason: "failure from tests, gates or safety checks" };
  const hit = transient.find(({ pattern }) => pattern.test(job.message));
  return hit ? { transient: true, reason: hit.reason } : { transient: false, reason: "no transient signature" };
}

export interface RerunPlan {
  rerun: boolean;
  reason: string;
  delayMs: number;
}

/** Reruns only when every failed job is transient and fewer than two reruns have happened. */
export function planRerun(jobs: FailedJob[], attempt: number): RerunPlan {
  if (!jobs.length) return { rerun: false, reason: "no failed jobs", delayMs: 0 };
  if (attempt > maxReruns) return { rerun: false, reason: `already rerun ${maxReruns} times`, delayMs: 0 };
  const verdicts = jobs.map(classify);
  const blocked = verdicts.find((v) => !v.transient);
  if (blocked) return { rerun: false, reason: blocked.reason, delayMs: 0 };
  return { rerun: true, reason: verdicts.map((v) => v.reason).join(", "), delayMs: rerunDelayMs * attempt };
}

export interface RerunClient {
  failedJobs(runId: number): Promise<FailedJob[]>;
  rerunFailedJobs(runId: number): Promise<void>;
  sleep(ms: number): Promise<void>;
}

/** `attempt` is the run's current attempt number (1 for the first). */
export async function rerunIfTransient(client: RerunClient, runId: number, attempt: number): Promise<RerunPlan> {
  const plan = planRerun(await client.failedJobs(runId), attempt);
  if (plan.rerun) {
    await client.sleep(plan.delayMs);
    await client.rerunFailedJobs(runId);
  }
  return plan;
}

export function ghRerunClient(repository: string): RerunClient {
  const gh = async (args: string[]) => (await promisify(execFile)("gh", args, { maxBuffer: 16 * 1024 * 1024 })).stdout;
  return {
    async failedJobs(runId) {
      // One weekly run has more than 100 jobs.
      const pages = JSON.parse(
        await gh(["api", "--paginate", "--slurp", `repos/${repository}/actions/runs/${runId}/jobs?per_page=100`]),
      ) as {
        jobs: {
          id: number;
          name: string;
          conclusion: string | null;
          steps: { name: string; conclusion: string | null }[];
        }[];
      }[];
      const jobs = pages.flatMap((page) => page.jobs).filter((job) => job.conclusion === "failure");
      return Promise.all(
        jobs.map(async (job) => {
          // Annotations carry the failing step's error line; job logs are never read or stored.
          const notes = JSON.parse(await gh(["api", `repos/${repository}/check-runs/${job.id}/annotations`])) as {
            message: string;
          }[];
          return {
            name: job.name,
            step: job.steps.find((step) => step.conclusion === "failure")?.name ?? "",
            message: notes.map((note) => note.message).join("\n"),
          };
        }),
      );
    },
    async rerunFailedJobs(runId) {
      await gh(["api", "-X", "POST", `repos/${repository}/actions/runs/${runId}/rerun-failed-jobs`]);
    },
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  };
}

/** Usage: rerun <run-id> <run-attempt> */
async function main(argv: string[]): Promise<number> {
  const [run, attempt] = argv.map(Number);
  if (!Number.isSafeInteger(run) || !Number.isSafeInteger(attempt)) throw new Error("Usage: rerun <run-id> <attempt>");
  const plan = await rerunIfTransient(ghRerunClient(process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb"), run!, attempt!);
  process.stdout.write(`${plan.rerun ? "Rerun requested" : "No rerun"}: ${plan.reason}.\n`);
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
