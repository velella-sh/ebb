import { metric } from "../../metrics/header.js";
// Run after a complete scheduled Monday run of Data schedule on main.
// Usage: node dist/tools/importers/kit/after-kit.js <run-id> <artifact-directory>
import { execFileSync } from "node:child_process";
import { glob, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { importerManifest } from "../manifest.js";

interface Observation {
  version: number;
  importers: string[];
  selection: string | null;
  requests: number;
  durationMs: number;
  failed: boolean;
}

const [id, directory] = process.argv.slice(2);
if (!id || !/^\d+$/u.test(id) || !directory) throw new Error("Supply the scheduled run ID and its artifact directory.");
const run = JSON.parse(
  execFileSync(
    "gh",
    ["run", "view", id, "--json", "url,event,headBranch,headSha,workflowName,status,conclusion,jobs"],
    {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    },
  ),
) as {
  url: string;
  event: string;
  headBranch: string;
  headSha: string;
  workflowName: string;
  status: string;
  conclusion: string;
  jobs: { name: string; conclusion: string }[];
};
if (
  run.event !== "schedule" ||
  run.headBranch !== "main" ||
  run.workflowName !== "Data schedule" ||
  run.status !== "completed"
) {
  throw new Error("Acceptance requires a completed weekly Data schedule run on main.");
}
if (!run.jobs.some(({ name, conclusion }) => name.startsWith("importers / ") && conclusion !== "skipped")) {
  throw new Error("The weekly workflow did not reach the importer jobs.");
}

const measurements = new Map<string, Observation>();
for await (const file of glob("ebb-importer-http-*/importer-http.json", { cwd: directory })) {
  const data = JSON.parse(await readFile(join(directory, file), "utf8")) as Observation;
  if (
    data.version !== 1 ||
    !Array.isArray(data.importers) ||
    !data.importers.length ||
    !Number.isSafeInteger(data.requests) ||
    data.requests < 0 ||
    !Number.isSafeInteger(data.durationMs) ||
    data.durationMs < 0 ||
    typeof data.failed !== "boolean" ||
    (data.selection !== null && typeof data.selection !== "string")
  )
    throw new Error(`Invalid HTTP metrics: ${file}`);
  for (const importer of data.importers) {
    if (!importerManifest.some(({ id }) => id === importer) || measurements.has(importer))
      throw new Error(`Unexpected or repeated metrics for ${importer}.`);
    measurements.set(importer, data);
  }
}
if (!measurements.size) throw new Error("No kit HTTP metrics were found in the scheduled run artifacts.");
const importers = [...importerManifest]
  .sort((left, right) => left.id.localeCompare(right.id))
  .map(({ id, schedule }) => {
    const measurement = measurements.get(id);
    const job = run.jobs.find(
      ({ name }) =>
        name.endsWith(` / draft (${id})`) ||
        (id === "declared" && name.includes(" / declared / ")) ||
        (id === "image-variants" && name.endsWith(" / draft official image variants")) ||
        (id.startsWith("npm-deprecated") && name.endsWith(" / ranked-npm / review")),
    );
    return { id, schedule, conclusion: job?.conclusion ?? null, measurement: measurement ?? null };
  });
await writeFile(
  "metrics/importers/after-kit.json",
  `${JSON.stringify(
    {
      ...metric({ commit: run.headSha }),
      run: { url: run.url, headSha: run.headSha, conclusion: run.conclusion },
      baseline: "metrics/importers/inventory.json",
      comparison:
        "The baseline recorded logical importer reads and job durations, without verified selection pins. The kit records actual HTTP attempts and source acquisition time. No deltas are calculated across these measurements.",
      importers,
    },
    null,
    2,
  )}\n`,
);
