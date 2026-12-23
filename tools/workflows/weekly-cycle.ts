// Input is the paginated jobs response from the current scheduled run.
import { readFileSync } from "node:fs";

interface Job {
  name: string;
  conclusion: string;
  started_at: string | number;
  completed_at: string | number;
  html_url: string;
}

const pages: { jobs: Job[] }[] = JSON.parse(readFileSync(0, "utf8"));
const jobs = pages.flatMap((page) => page.jobs).filter((job) => job.conclusion === "success");
const order = [
  "sources",
  "wait-for-sources",
  "reverify",
  "wait-for-reverify",
  "review-trail",
  "wait-for-review-trail",
  "vendor-drift",
  "wait-for-refresh",
  "importers",
  "wait-for-importers",
  "data-release",
];
const stages: { name: string; startedAt: Job["started_at"]; completedAt: Job["completed_at"]; url: string }[] = [];
for (const name of order) {
  const stage = jobs.filter((job) => job.name.startsWith(`${name} / `));
  if (!stage.length) throw new Error(`missing stage ${name}`);
  const first = stage.reduce((a, b) => (b.started_at < a.started_at ? b : a));
  const last = stage.reduce((a, b) => (b.completed_at >= a.completed_at ? b : a));
  const previous = stages.at(-1);
  if (previous && first.started_at < previous.completedAt) throw new Error(`overlapping stage ${name}`);
  stages.push({ name, startedAt: first.started_at, completedAt: last.completed_at, url: last.html_url });
}
const env = process.env;
const repository = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`;
console.log(
  JSON.stringify(
    {
      run: `${repository}/actions/runs/${env.GITHUB_RUN_ID}`,
      release: `${repository}/releases/tag/${env.TAG}`,
      checkout: env.CHECKOUT ?? null,
      mergedCommits: (env.MERGED_COMMITS ?? "").split(" "),
      stages,
    },
    null,
    2,
  ),
);
