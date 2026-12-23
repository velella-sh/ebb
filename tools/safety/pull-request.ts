// Shared by the two publishers that open auto-merging data pull requests.
import { capture, check } from "../process/exec.ts";

export const BOT = [
  "-c",
  "user.name=github-actions[bot]",
  "-c",
  "user.email=41898282+github-actions[bot]@users.noreply.github.com",
];

/**
 * Auto-merge may merge immediately when no checks are required. Refuse to
 * publish a candidate unless the production check contexts are enforced.
 */
export function requireStatusChecks() {
  const rules: { type: string; parameters?: { required_status_checks: { context: string }[] } }[] = JSON.parse(
    capture("gh", ["api", `repos/${process.env.GH_REPO}/rules/branches/main`]),
  );
  const enforced = new Set(
    rules
      .filter((rule) => rule.type === "required_status_checks")
      .flatMap((rule) => rule.parameters!.required_status_checks.map(({ context }) => context)),
  );
  const required = ["check (node 24)", "Registry gates", "Registry accuracy", "Registry canary"];
  check(
    required.every((context) => enforced.has(context)),
    "The required status checks are not enforced on main.",
  );
}

export const remoteHead = (ref: string) => capture("git", ["ls-remote", "origin", ref]).split("\t")[0] ?? "";

export function openPullRequest(branch: string): { number: number; body: string } | undefined {
  const list: { number: number; body: string; isCrossRepository: boolean }[] = JSON.parse(
    capture("gh", [
      "pr",
      "list",
      "--head",
      branch,
      "--base",
      "main",
      "--state",
      "open",
      "--json",
      "number,body,isCrossRepository",
    ]),
  );
  return list.find((pr) => !pr.isCrossRepository);
}

/** Reset checkout's Authorization header for this push, including headers from its credential include. */
export function pushArguments(ref: string, expected: string, head: string) {
  return [
    "-c",
    "http.https://github.com/.extraheader=",
    "push",
    `--force-with-lease=${ref}:${expected}`,
    "origin",
    `${head}:${ref}`,
  ];
}
