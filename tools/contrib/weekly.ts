import { metric } from "../metrics/header.js";
import { execFileSync } from "node:child_process";
import { packedMatch } from "./proof.js";
import { registryRules } from "../rules/rule-cases.js";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { ledger, week } from "./author.js";

const { merged, reverted } = ledger();
const now = Date.now();
const date = new Date(now).toISOString().slice(0, 10);
const recent = merged.filter((row) => row.at > now - week);
const count = (rows: typeof merged) => rows.reduce((total, row) => total + row.ids.length, 0);
function api(path: string) {
  return JSON.parse(
    execFileSync("gh", ["api", "--paginate", "--slurp", "repos/velella-sh/ebb/" + path], { encoding: "utf8" }),
  ).flat();
}
// Carried is the outstanding backlog at the weekly cutoff. Count each open PR once.
let carried = 0;
for (const pr of api("pulls?base=main&state=open&per_page=100")) {
  if (!pr.head.repo?.fork && !pr.head.ref.startsWith("ebb/issue-")) continue;
  for (const page of api("commits/" + pr.head.sha + "/check-runs?check_name=Contribution%20evidence")) {
    for (const check of page.check_runs) {
      if (
        check.app.slug === "github-actions" &&
        check.conclusion === "neutral" &&
        /^contrib-\d+$/.test(check.external_id)
      )
        carried += Number(check.external_id.slice(8));
    }
  }
}
const record = {
  date,
  merged: count(recent),
  carried,
  reverted: count(merged.filter((row) => (reverted.get(row.sha) ?? 0) > now - week)),
  commits: recent.map((row) => row.sha),
};
writeFileSync("metrics/contrib/" + date + ".json", JSON.stringify(metric(record), null, 2) + "\n");

if (!existsSync("metrics/contrib/first.json")) {
  const stamped = new Set(
    (await registryRules(".")).filter((r) => r.provenance.importer === "contrib").map((r) => r.id),
  );
  const first = [...merged]
    .reverse()
    .find((r) => !r.issue && r.outside && !reverted.has(r.sha) && r.ids.every((id) => stamped.has(id)));
  if (first) {
    const packed = await packedMatch(first.ids);
    const repo = "https://github.com/velella-sh/ebb";
    const runs = repo + "/actions/runs/";
    const proof = {
      pull: repo + "/pull/" + first.number,
      merge: first.sha,
      inspection: runs + first.inspection,
      verification: runs + first.verification,
      packedRun: runs + process.env.GITHUB_RUN_ID,
      packed,
    };
    writeFileSync("metrics/contrib/first.json", JSON.stringify(metric(proof), null, 2) + "\n");
    writeFileSync(
      "metrics/contrib/acceptance.md",
      "## Outside contribution acceptance\n\n[PR #" +
        first.number +
        "](" +
        proof.pull +
        ") · [Inspection](" +
        proof.inspection +
        ") · [Automatic merge](" +
        proof.verification +
        ") · [Packed check](" +
        proof.packedRun +
        ")\n\nPacked check matched `" +
        packed.ruleId +
        "` for `" +
        packed.purl +
        "` at `" +
        packed.version +
        "`.\n",
    );
  }
}

const issueFile = "metrics/contrib/issues.json";
const firstIssue = [...merged].reverse().find((r) => r.issue && r.outside && r.product && !reverted.has(r.sha));
if (firstIssue && !JSON.parse(readFileSync(issueFile, "utf8")).issue) {
  const packed = await packedMatch(firstIssue.ids);
  const repo = "https://github.com/velella-sh/ebb";
  const runs = repo + "/actions/runs/";
  writeFileSync(
    issueFile,
    JSON.stringify(
      {
        ...metric({ commit: firstIssue.sha }),
        issue: repo + "/issues/" + firstIssue.issue,
        pull: repo + "/pull/" + firstIssue.number,
        merge: firstIssue.sha,
        inspection: runs + firstIssue.inspection,
        verification: runs + firstIssue.verification,
        packedRun: runs + process.env.GITHUB_RUN_ID,
        packed,
      },
      null,
      2,
    ) + "\n",
  );
}
