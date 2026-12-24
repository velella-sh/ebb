// Publish a candidate prepared by a trusted refresh job from the default branch.
import { appendFileSync, existsSync } from "node:fs";
import { capture, check, run, succeeds } from "../process/exec.ts";
import { BOT, openPullRequest, pushArguments, remoteHead, requireStatusChecks } from "./pull-request.ts";

const [category, body] = process.argv.slice(2);
const env = process.env;
check(
  env.GITHUB_REF === "refs/heads/main" &&
    category &&
    body &&
    /^(contrib|precision|transitions|reverify|source-heal|vendor-drift|review-trail|osv-lines)(-[a-z0-9-]+)?$/u.test(
      category,
    ),
  "Run on main with a known refresh category and a body file.",
);

function publish(category: string, body: string) {
  check(env.EBB_AUTOMATION_TOKEN, "Set EBB_DATA_AUTOMATION_TOKEN to publish refresh changes");
  env.GH_TOKEN = env.EBB_AUTOMATION_TOKEN;
  env.GH_REPO = env.GITHUB_REPOSITORY;
  // Only the last line of standard output is the pull request URL; everything else goes to standard error.
  const log = { stdio: ["ignore", 2, 2] as ["ignore", number, number] };
  const base = capture("git", ["rev-parse", "HEAD"]);
  const branch = `data/refresh-${category}`;
  const ref = `refs/heads/${branch}`;
  const title = `data: refresh lifecycle evidence (${category})`;
  appendFileSync(
    body,
    `\n[Refresh workflow run](${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID})\n`,
  );
  requireStatusChecks();

  // Only the evidence, its associated cases, release notes, and reviewed data may be published.
  const add = (...paths: string[]) => run("git", ["add", "--", ...paths], log);
  if (category.startsWith("contrib-")) add("metrics/vendor-feeds/manual.json");
  if (category === "osv-lines") add("src/data-update/osv-lines.ts", "tests/fixtures/osv-lines.json");
  if (category === "precision") add("README.md", "docs/accuracy.md", "metrics/precision", "metrics/contrib");
  add("registry", "cases", "DATA-CHANGELOG.md", "tools/rule-checks", "tools/vendor-drift/locators.json");
  if (existsSync("metrics/refresh")) add("metrics/refresh");
  run("git", [...BOT, "commit", "-m", title], log);
  const head = capture("git", ["rev-parse", "HEAD"]);
  run("npm", ["run", "build", "--silent"], log);
  run("node", ["dist/tools/safety/checks.js", "candidate", base], log);
  check(remoteHead("refs/heads/main") === base, "Main moved while preparing the refresh.");

  run("gh", ["auth", "setup-git"]);
  const remote = capture("git", ["ls-remote", "--refs", "origin", ref]).split("\t")[0] ?? "";
  const pr = openPullRequest(branch);
  run("git", pushArguments(ref, remote, head), log);
  let number = pr ? String(pr.number) : "";
  if (number) run("gh", ["pr", "edit", number, "--body-file", body], log);
  else
    number = capture("gh", ["pr", "create", "--head", branch, "--base", "main", "--title", title, "--body-file", body]);
  run("gh", ["pr", "merge", number, "--auto", "--squash", "--match-head-commit", head], log);
  run("gh", ["pr", "view", number, "--json", "url", "--jq", ".url"]);
}

if (!succeeds("git", ["diff", "--quiet"])) publish(category, body);
