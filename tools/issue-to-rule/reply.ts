import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { FormError, parse } from "./parse.js";
export type Issue = {
  number: number;
  body: string;
  state: string;
  user: { id: number; type: string };
  labels: { name: string }[];
  author_association: string;
  pull_request?: unknown;
};
export function api(path: string, data?: object, method = "POST") {
  return JSON.parse(
    execFileSync(
      "gh",
      ["api", "repos/" + process.env.GITHUB_REPOSITORY + "/" + path, ...(data ? ["-X", method, "--input", "-"] : [])],
      {
        input: JSON.stringify(data),
        encoding: "utf8",
        maxBuffer: 16000000,
        env:
          path.startsWith("issues/") && process.env.EBB_ISSUE_TOKEN
            ? { ...process.env, GH_TOKEN: process.env.EBB_ISSUE_TOKEN }
            : process.env,
      },
    ),
  );
}
export function kind(i: Issue) {
  if (i.state !== "open" || i.pull_request || !i.body || i.user.type !== "User") return;
  if (i.labels.some((l) => l.name === "new-product")) return "product";
  if (!i.labels.some((l) => l.name === "area:data")) return;
  if (/^### Package registry$/m.test(i.body)) return "declared";
  if (/^### Rule ID$/m.test(i.body)) return "correction";
}
export function submission(i: Issue) {
  const type = kind(i);
  if (type !== "product" && type !== "correction") throw new FormError("Restore the issue form and label.");
  const digest = createHash("sha256")
    .update(JSON.stringify([i.number, i.user.id, type, i.body]))
    .digest("hex");
  return { form: parse(i.body, type === "correction"), branch: "ebb/issue-" + i.number + "-" + digest };
}
export function feedback(error: unknown) {
  return (
    (error instanceof FormError
      ? error.message
      : "The registry checks could not validate this rule. Check the ecosystem, versions and snapshot.") +
    " Edit the form to retry."
  );
}
export function comment(number: number, body: string) {
  api("issues/" + number + "/comments", { body });
}
export function resolution(id: string, sha: string, carried: boolean) {
  if (carried) return;
  return (
    "Merged [" +
    id +
    "](https://github.com/" +
    process.env.GITHUB_REPOSITORY +
    "/commit/" +
    sha +
    "). [Public rule page](https://velella.sh/ebb/rules/" +
    id +
    "/)."
  );
}
