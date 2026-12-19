import { readFileSync } from "node:fs";
import { git } from "../safety/git.js";
import { candidate } from "./declared.js";
import { prepare } from "./draft.js";
import { api, comment, feedback, kind, submission, type Issue } from "./reply.js";
async function open() {
  const { issue }: { issue: Issue } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, "utf8"));
  if (!kind(issue)) return;
  if (process.env.GITHUB_REPOSITORY === "velella-sh/ebb" && api("milestones/12").state !== "closed") return;
  const current: Issue = api("issues/" + issue.number);
  if (!kind(current) || current.body !== issue.body) return;
  let change;
  try {
    if (kind(current) === "declared") {
      candidate(current.body);
      return comment(
        issue.number,
        "Queued for the next declaration crawl. Validation requires an owned repository and a pinned release.",
      );
    }
    const { branch, form } = submission(current);
    const owner = process.env.GITHUB_REPOSITORY!.split("/")[0];
    if (api("pulls?state=open&head=" + owner + ":" + branch).length) return;
    change = { branch, ...(await prepare(form, new Date().toISOString().slice(0, 10))) };
  } catch (error) {
    console.error(error);
    return comment(issue.number, feedback(error));
  }
  const { branch, files } = change;
  git(["add", "--", ...files]);
  git([
    "-c",
    "user.name=github-actions[bot]",
    "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "commit",
    "-m",
    "data: lifecycle issue #" + issue.number,
  ]);
  if (submission(api("issues/" + issue.number)).branch !== branch) return;
  git([
    "-c",
    "credential.helper=",
    "-c",
    "credential.helper=!gh auth git-credential",
    "push",
    "origin",
    "HEAD:refs/heads/" + branch,
  ]);
  const pull = api("pulls", {
    base: "main",
    head: branch,
    title: "data: verify lifecycle issue #" + issue.number,
    body: "From #" + issue.number + ". Recheck the original form before merging.",
  });
  comment(issue.number, "Drafted #" + pull.number + ". The rule will be checked against your contribution allowance.");
}
await open();
