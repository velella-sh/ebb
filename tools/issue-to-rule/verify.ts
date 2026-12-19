import { git } from "../safety/git.js";
import { runSafetyChecks } from "../safety/checks.js";
import { prepare } from "./draft.js";
import { api, submission, type Issue } from "./reply.js";

export function origin(branch: string) {
  const match = /^ebb\/issue-([1-9]\d*)-[a-f0-9]{64}$/.exec(branch);
  if (!match) throw Error("Invalid issue branch");
  const issue: Issue = api("issues/" + match[1]);
  const request = submission(issue);
  if (request.branch !== branch) throw Error("Issue has changed");
  return { issue, ...request };
}
export async function verifyIssue(request: ReturnType<typeof origin>, base: string, head: string) {
  // Rebuild on trusted main. No files or scripts from the PR enter the workspace.
  const day = git(["show", "-s", "--format=%cs", head]).trim();
  if (day > new Date().toISOString().slice(0, 10)) throw Error("Future submission");
  const { id, files } = await prepare(request.form, day);
  git(["add", "--", ...files]);
  const tree = git(["write-tree"]).trim();
  if (git(["merge-tree", "--write-tree", base, head]).trim() !== tree) throw Error("Draft differs from verified issue");
  git(["-c", "user.name=Verifier", "-c", "user.email=verify@localhost", "commit", "-m", "Verify lifecycle issue"]);
  if (!Object.values(await runSafetyChecks(base, base)).every(Boolean)) throw Error("Issue safety checks failed");
  return [id];
}
