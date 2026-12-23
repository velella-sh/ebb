import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { capture, check, run } from "../process/exec.ts";

const [inputs] = process.argv.slice(2);
check(inputs, "Supply the input directory.");
const repository = process.env.GITHUB_REPOSITORY!;
mkdirSync(join(inputs, "outcomes"), { recursive: true });
run("gh", ["release", "download", "repo-scan-2026-12-05", "--repo", repository, "-p", "results.jsonl", "-D", inputs]);
// Only consume artifacts from weekly runs of the trusted main schedule.
const runs: { databaseId: number; createdAt: string }[] = JSON.parse(
  capture("gh", [
    "run",
    "list",
    "--repo",
    repository,
    "--workflow",
    "schedule.yml",
    "--branch",
    "main",
    "--event",
    "schedule",
    "--limit",
    "40",
    "--json",
    "databaseId,createdAt",
  ]),
);
for (const { databaseId, createdAt } of runs) {
  if (new Date(createdAt).getUTCDay() !== 1) continue;
  const names = capture("gh", [
    "api",
    `repos/${repository}/actions/runs/${databaseId}/artifacts?per_page=100`,
    "--paginate",
    "--jq",
    ".artifacts[] | select(.expired == false) | .name",
  ]);
  if (!names.split("\n").some((name) => name.startsWith("gap-outcomes-"))) continue;
  run("gh", [
    "run",
    "download",
    String(databaseId),
    "--repo",
    repository,
    "--pattern",
    "gap-outcomes-*",
    "-D",
    join(inputs, "outcomes", String(databaseId)),
  ]);
}
