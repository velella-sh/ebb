import { execFileSync } from "node:child_process";
import { existsSync, appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { origin, verifyIssue } from "../issue-to-rule/verify.js";
import { api as issueApi, comment, resolution } from "../issue-to-rule/reply.js";
import { history } from "../precision/report.js";
import { git } from "../safety/git.js";
import { ledger, remaining } from "./author.js";
import { verify } from "./verify.js";

const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
const repo = "repos/" + repository + "/";
function api(path: string, body?: object, method = "POST") {
  return JSON.parse(
    execFileSync("gh", ["api", repo + path, ...(body ? ["-X", method, "--input", "-"] : [])], {
      encoding: "utf8",
      input: JSON.stringify(body),
    }),
  );
}
export function ready(checks: { name: string; bucket: string }[]) {
  return (
    ["check (node 24)", "Registry gates", "Registry accuracy", "Registry canary", "Schema compatibility"].every(
      (name) => checks.some((c) => c.name === name && c.bucket === "pass"),
    ) && checks.every((c) => ["pass", "skipping"].includes(c.bucket))
  );
}

function pull(number: number, head: string) {
  const pr = api("pulls/" + number);
  if (
    pr.state !== "open" ||
    pr.draft ||
    pr.base.ref !== "main" ||
    (pr.head.repo?.id === pr.base.repo.id
      ? !pr.head.ref.startsWith("ebb/issue-")
      : !pr.head.repo?.fork || repository !== "velella-sh/ebb") ||
    pr.head.sha !== head ||
    pr.base.sha !== git(["rev-parse", "HEAD"]).trim()
  )
    throw Error("Stale or ineligible PR");
  return pr;
}

async function inspectRun(number: number, head: string) {
  const pr = pull(number, head);
  const runs = api("actions/workflows/contrib-verify.yml/runs?event=pull_request&status=success&head_sha=" + head);
  const run = runs.workflow_runs.find(
    (r: { head_repository?: { id: number }; id: number }) =>
      r.head_repository?.id === pr.head.repo.id && (!process.env.RUN_ID || r.id === Number(process.env.RUN_ID)),
  );
  if (!run) return;
  const request = pr.head.repo.id === pr.base.repo.id ? origin(pr.head.ref) : undefined;
  git(["fetch", "--no-tags", "origin", "refs/pull/" + number + "/head"]);
  if (git(["rev-parse", "FETCH_HEAD"]).trim() !== head) throw Error("Stale submission");
  const base = git(["rev-parse", "HEAD"]).trim();
  const ids = request ? await verifyIssue(request, base, head) : await verifyFork(number, head, run.id);
  if (!ids) return;
  git(["switch", "--detach", base]);
  const author = request?.issue.user.id ?? pr.user.id;
  const failed = new Set(
    (await history()).flatMap((r) => r.groups.filter((g) => g.importer === "contrib").flatMap((g) => g.disagreements)),
  );
  const carried = ids.length > remaining(author, Date.now(), ledger(), failed);
  writeFileSync(
    process.env.RUNNER_TEMP + "/decision.json",
    JSON.stringify({
      ids,
      author,
      carried,
      inspection: run.id,
      issue: request?.issue.number,
      product: request ? !request.form.correction : undefined,
    }),
  );
  appendFileSync(process.env.GITHUB_OUTPUT!, "eligible=" + !carried + "\n");
}

async function verifyFork(number: number, head: string, runId: number) {
  const artifact = api("actions/runs/" + runId + "/artifacts").artifacts.find(
    (a: { name: string; expired: boolean }) => a.name === "registry-submission" && !a.expired,
  );
  if (!artifact) return;
  const zip = execFileSync("gh", ["api", repo + "actions/artifacts/" + artifact.id + "/zip"], { maxBuffer: 16000000 });
  // Stream a single member. Never extract paths from a fork into the workspace.
  const path = process.env.RUNNER_TEMP + "/submission.zip";
  writeFileSync(path, zip);
  const data = JSON.parse(
    execFileSync("unzip", ["-p", path, "submission.json"], { encoding: "utf8", maxBuffer: 32000000 }),
  );
  if (data.number !== number || data.head !== head) throw Error("Wrong submission");
  return verify(data, head);
}

function report(head: string) {
  const result = process.env.RESULT;
  if (result === "success" && !existsSync(process.env.RUNNER_TEMP + "/decision.json")) return;
  const decision =
    result === "success" ? JSON.parse(readFileSync(process.env.RUNNER_TEMP + "/decision.json", "utf8")) : undefined;
  const conclusion = !decision ? "failure" : decision.carried ? "neutral" : "success";
  api("check-runs", {
    name: "Contribution evidence",
    external_id: "contrib-" + (decision?.ids.length ?? 0),
    head_sha: head,
    status: "completed",
    conclusion,
    output: {
      title: decision?.carried ? "Carried to next allowance" : decision ? "Verified" : "Manual review needed",
      summary: decision ? decision.ids.length + " rules" : "Inspect the trusted contribution run for the failed gate.",
    },
    details_url: "https://github.com/" + repository + "/actions/runs/" + process.env.GITHUB_RUN_ID,
  });
}
function publish(number: number, head: string) {
  const decision = JSON.parse(readFileSync(process.env.RUNNER_TEMP + "/decision.json", "utf8"));
  if (decision.carried) throw Error("Deferred");
  const checks = JSON.parse(
    execFileSync("gh", ["pr", "checks", String(number), "--json", "name,bucket"], { encoding: "utf8" }),
  );
  if (!ready(checks)) throw Error("Waiting for passing checks");
  const pr = pull(number, head);
  const request = pr.head.repo.id === pr.base.repo.id ? origin(pr.head.ref) : undefined;
  if (request?.issue.number !== decision.issue || (request?.issue.user.id ?? pr.user.id) !== decision.author)
    throw Error("Author changed");
  const record = Buffer.from(
    JSON.stringify({
      author: decision.author,
      ids: decision.ids,
      number,
      inspection: decision.inspection,
      verification: Number(process.env.GITHUB_RUN_ID),
      issue: decision.issue,
      product: decision.product,
      outside: ["NONE", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "FIRST_TIMER"].includes(
        request?.issue.author_association ?? pr.author_association,
      ),
    }),
  ).toString("base64");
  // A queued auto-merge can follow later pushes. Merge only the verified SHA.
  const merged = api(
    "pulls/" + number + "/merge",
    {
      sha: head,
      merge_method: "squash",
      commit_title: "data: verified contribution (#" + number + ")",
      commit_message: "Ebb-Contribution: " + record,
    },
    "PUT",
  );
  if (!merged.merged || !/^[a-f0-9]{40}$/.test(merged.sha)) throw Error("Merge refused");
  if (request) {
    appendFileSync(process.env.GITHUB_OUTPUT!, "issue=true\n");
    const body = resolution(decision.ids[0], merged.sha, decision.carried);
    if (body && origin(pr.head.ref).issue.number === decision.issue) {
      comment(decision.issue, body);
      issueApi("issues/" + decision.issue, { state: "closed", state_reason: "completed" }, "PATCH");
    }
  }
  appendFileSync(process.env.GITHUB_OUTPUT!, "merged=" + merged.sha + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const number = Number(process.env.PR),
    head = process.env.HEAD_SHA!;
  if (!Number.isSafeInteger(number) || number <= 0 || !/^([0-9a-f]{40})$/.test(head)) throw Error("Invalid PR");
  if (process.argv[2] === "inspect") await inspectRun(number, head);
  else if (process.argv[2] === "report") report(head);
  else if (process.argv[2] === "publish") publish(number, head);
}
