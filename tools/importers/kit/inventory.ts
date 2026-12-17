// Supply the four historical workflow snapshots (`gh run view --json jobs,url,startedAt,updatedAt,conclusion,headSha`)
// and the corresponding extracted `ebb-importer-summary-*` artifact directories beside them.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { importerManifest } from "../manifest.js";
import { validateSummary } from "./summary.js";

interface Job {
  name: string;
  conclusion: string;
  startedAt: string;
  completedAt: string;
}

interface Run {
  url: string;
  startedAt: string;
  updatedAt: string;
  conclusion: string;
  headSha: string;
  jobs: Job[];
}

function duration(start: string, end: string): number | null {
  const ms = Date.parse(end) - Date.parse(start);
  return Number.isFinite(ms) && ms >= 0 ? ms : null;
}

const ranked = new Set(["dotnet-2", "go-2", "java-2", "php-2", "pypi-inactive", "pypi-status", "rust-2"]);
const otherHosts: Record<string, string[]> = {
  "actions-archived": ["api.github.com"],
  "container-tags": ["api.github.com", "raw.githubusercontent.com", "web.archive.org"],
  declared: ["api.github.com", "raw.githubusercontent.com"],
  "distro-packages": ["sources.debian.org", "api.launchpad.net", "gitlab.alpinelinux.org", "access.redhat.com"],
  "dotnet-2": ["api.nuget.org"],
  "image-variants": ["api.github.com", "raw.githubusercontent.com"],
  "java-2": ["repo.maven.apache.org"],
  "npm-deprecated": ["api.npmjs.org", "replicate.npmjs.com"],
  "npm-deprecated-versions": ["api.npmjs.org", "replicate.npmjs.com"],
  osv: ["api.osv.dev"],
  "pypi-inactive": ["pypi.org"],
  "runner-images": ["api.github.com", "raw.githubusercontent.com"],
  "runtime-support": ["registry.npmjs.org", "pypi.org"],
  "rust-2": ["crates.io"],
};

function historicalJob(id: string, jobs: Job[]) {
  return (
    jobs.find(({ name }) => name === `draft (${id})` || name.endsWith(` / draft (${id})`)) ??
    jobs.find(({ name }) => {
      if (id.startsWith("npm-deprecated")) return name === "ranked-npm / review";
      if (id === "image-variants") return name === "draft official image variants";
      if (id === "declared") return name.startsWith("declared / ");
      return false;
    })
  );
}

async function inventory(directory: string, ids: string[]) {
  const runs = await Promise.all(
    ids.map(async (id) => ({
      id,
      ...(JSON.parse(await readFile(join(directory, `${id}.json`), "utf8")) as Run),
    })),
  );
  const importers = await Promise.all(
    [...importerManifest]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(async ({ id, importer, schedule }) => {
        const npm = id.startsWith("npm-deprecated");
        const hosts = [
          ...new Set([
            ...("sources" in importer ? importer.sources.map(({ url }) => new URL(url).host) : []),
            ...(otherHosts[id] ?? []),
          ]),
        ].sort();
        return {
          id,
          schedule,
          hosts,
          retry: npm
            ? "public registry read retry and npm pacing"
            : id.startsWith("pypi-")
              ? "PyPI backoff and cooldown"
              : "runner retry on transport and server errors",
          cache: npm
            ? "npm incremental change feed and rotating recheck"
            : id.startsWith("pypi-")
              ? "compact Simple API ETag cache"
              : id === "dotnet-2"
                ? "NuGet catalog cursor"
                : null,
          checkpoint: npm ? "persistent candidate observations" : ranked.has(id) ? "ranked request checkpoint" : null,
          testStyle: "offline source fixtures and importer assertions",
          weekly: await Promise.all(
            runs.map(async (run) => {
              const job = historicalJob(id, run.jobs);
              const summary = await readFile(
                join(directory, run.id, `ebb-importer-summary-${id}`, "importer-summary.json"),
                "utf8",
              ).then(
                (text) => validateSummary(JSON.parse(text)),
                (error: NodeJS.ErrnoException) => {
                  if (error.code !== "ENOENT") throw error;
                  return undefined;
                },
              );
              return {
                run: run.id,
                requests: summary?.requests ?? null,
                durationMs: job ? duration(job.startedAt, job.completedAt) : null,
                conclusion: job?.conclusion ?? null,
              };
            }),
          ),
        };
      }),
  );
  return {
    requestMetric: "Logical importer reads reported by retained summary artifacts; null means unmeasured.",
    durationMetric: "GitHub Actions job elapsed time; ranked npm jobs may cover both modes.",
    runs: runs.map(({ id, url, headSha, startedAt, updatedAt, conclusion }) => ({
      id,
      url,
      headSha,
      startedAt,
      durationMs: duration(startedAt, updatedAt),
      conclusion,
    })),
    importers,
  };
}

const [directory, ...ids] = process.argv.slice(2);
if (!directory || ids.length !== 4 || new Set(ids).size !== 4 || ids.some((id) => !/^\d+$/u.test(id))) {
  throw new Error("Usage: inventory <download directory> <newest run> <run> <run> <oldest run>");
}
await writeFile("metrics/importers/inventory.json", `${JSON.stringify(await inventory(directory, ids), null, 2)}\n`);
