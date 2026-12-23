import { copyFileSync, existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { capture, check, run } from "../process/exec.ts";
import { BOT, openPullRequest, pushArguments, remoteHead, requireStatusChecks } from "./pull-request.ts";

const [importer, state] = process.argv.slice(2);
const env = process.env;
check(
  env.GITHUB_REF === "refs/heads/main" && importer && /^[a-z0-9]+(-[a-z0-9]+)*$/u.test(importer) && state,
  "Run on main with an importer and a state directory.",
);
const read = (name: string) => readFileSync(join(state, name), "utf8").trim();
const decision = existsSync(join(state, "decision")) ? read("decision") : "skipped";

function promote() {
  env.GH_TOKEN = env.EBB_AUTOMATION_TOKEN;
  env.GH_REPO = env.GITHUB_REPOSITORY;
  const branch = `importers/${importer}`;
  const ref = `refs/heads/${branch}`;
  const marker = `<!-- ebb-auto-promote:${importer} -->`;
  const base = capture("git", ["rev-parse", "HEAD"]);
  // Keep retries and overlapping schedules from publishing a superseded observation.
  if (remoteHead("refs/heads/main") !== base) return;
  const pr = openPullRequest(branch);
  if (pr) check(pr.body.startsWith(`${marker}\n`), "The open pull request is not managed by this importer.");
  let number = pr ? String(pr.number) : "";
  const close = () => {
    if (number) run("gh", ["pr", "close", number]);
  };
  if (decision === "clean" || decision === "hold") return close();
  if (decision !== "candidate") process.exit(2);
  requireStatusChecks();
  const ecosystem = read("ecosystem");
  const count = read("rule-count");
  check(/^[a-z0-9-]+$/u.test(ecosystem) && /^[1-9]\d*$/u.test(count), "Invalid candidate metadata.");
  const path = `registry/${ecosystem}.json`;
  copyFileSync(join(state!, "candidate.json"), path);
  const title = `data: promote verified ${importer} rules`;
  const trailers = `Ebb-Importer: ${importer}\nEbb-Auto-Merged-Rules: ${count}`;
  const paths = [path];
  const archived = existsSync(join(state!, "archive-head"));
  if (archived) {
    const archiveHead = read("archive-head");
    check(
      /^[a-f0-9]{40}$/u.test(archiveHead) && capture("git", ["rev-parse", `${archiveHead}^`]) === base,
      "Invalid archive head.",
    );
    run("git", ["reset", "--mixed", archiveHead]);
    const restore = (folder: string) => run("git", ["restore", `--source=${archiveHead}`, "--worktree", "--", folder]);
    if (ecosystem === "npm") {
      restore("importer-evidence/npm-full");
      paths.push("metrics/coverage/npm-full.json");
    } else if (importer!.startsWith("distro-") || importer!.startsWith("vendor-")) {
      restore("importer-evidence/vendor-feeds");
    } else {
      restore("importer-evidence/registries-rest");
      paths.push("metrics/coverage/registries-rest.json");
    }
    paths.push(`cases/${ecosystem}.json`, "tools/rule-checks/evidence.json", "tools/rule-checks/captures");
    run("npm", [
      "exec",
      "--no",
      "--",
      "biome",
      "format",
      "--write",
      path,
      `cases/${ecosystem}.json`,
      "tools/rule-checks/evidence.json",
    ]);
  }
  if (existsSync(`registry/shards/${ecosystem}`) && statSync(`registry/shards/${ecosystem}`).isDirectory()) {
    run("node", ["dist/tools/build/registry-shards.js", path]);
    paths[0] = `registry/shards/${ecosystem}`;
  }
  if (archived) run("git", ["add", "--", ...paths]);
  // The admitted rules can already be on main, which leaves nothing to publish.
  if (!capture("git", ["status", "--porcelain", "--", ...paths])) return close();
  run("git", [...BOT, "commit", "-m", title, "-m", trailers, "--", ...paths]);
  const head = capture("git", ["rev-parse", "HEAD"]);
  try {
    run("npm", ["run", "build", "--silent"]);
    try {
      run("node", ["dist/tools/safety/checks.js", "candidate", base]);
    } catch (error) {
      close();
      throw error;
    }
    run("gh", ["auth", "setup-git"]);
    const remote = capture("git", ["ls-remote", "--refs", "origin", ref]).split("\t")[0] ?? "";
    if (remoteHead("refs/heads/main") !== base) return;
    run("git", pushArguments(ref, remote, head));
    const runUrl = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
    const bodyFile = join(state!, "pr.md");
    writeFileSync(
      bodyFile,
      `${marker}\n\nApply the budgeted, machine-verified changes from ${importer}.\n\n[Importer run](${runUrl})\n\n${trailers}\n`,
    );
    if (number) run("gh", ["pr", "edit", number, "--body-file", bodyFile]);
    else
      number = capture("gh", [
        "pr",
        "create",
        "--head",
        branch,
        "--base",
        "main",
        "--title",
        title,
        "--body-file",
        bodyFile,
      ]);
    run("gh", [
      "pr",
      "merge",
      number,
      "--auto",
      "--squash",
      "--match-head-commit",
      head,
      "--subject",
      title,
      "--body",
      trailers,
    ]);
  } finally {
    run("git", ["switch", "--detach", base]);
  }
}

if (decision !== "skipped") {
  if (env.EBB_AUTOMATION_TOKEN) promote();
  else if (decision === "candidate") {
    console.log("::error::Set EBB_DATA_AUTOMATION_TOKEN to enable verified importer pull requests.");
    process.exit(1);
  }
}
