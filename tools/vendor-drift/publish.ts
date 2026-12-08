import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { promisify } from "node:util";
import { replayTimestamp } from "../archive-reference.js";
import { loadRegistries } from "../check-sources.js";
import { compare, type Drift } from "./compare.js";
import { type Locators, dateLocators } from "./locator.js";
import { documentKey, freshCapture, prBody, updateDraftFiles, type Capture } from "./propose.js";
import { type ScanResult, type ScanState, readPolicies } from "./scan.js";

const run = promisify(execFile);
const git = (args: string[], cwd?: string) => run("git", args, { cwd });
const gh = async (args: string[]) => (await run("gh", args)).stdout.trim();
const MAX_PRS = 3;
const MAX_ISSUES = 10;
const ISSUE_MARKER = "<!-- ebb-vendor-drift-error:";

function normalizedChanges(changes: readonly Drift[]): string {
  return JSON.stringify(changes.map(({ target, observed }) => [target.ruleId, target.releaseLine, observed]).sort());
}

async function openDraft(
  source: string,
  changes: readonly Drift[],
  capture: Capture,
  ruleRegistries: ReadonlyMap<string, string>,
  base: string,
): Promise<string> {
  const short = documentKey(source);
  const branch = `data/vendor-drift-${short}-${capture.day}`;
  const temporary = await mkdtemp(join(tmpdir(), "ebb-vendor-drift-"));
  const tree = join(temporary, "tree");
  try {
    await git(["worktree", "add", "--detach", tree, "HEAD"]);
    const files = await updateDraftFiles(tree, source, changes, capture, ruleRegistries);
    await run(process.execPath, [join(process.cwd(), "dist/tools/changed-rules.js"), "--all"], { cwd: tree });
    const body = join(temporary, "body.md");
    await writeFile(body, prBody(source, changes, capture));
    await git(["add", "--", ...files], tree);
    await git(
      [
        "-c",
        "user.name=github-actions[bot]",
        "-c",
        "user.email=41898282+github-actions[bot]@users.noreply.github.com",
        "commit",
        "-m",
        `data: propose vendor deadline updates (${short})`,
      ],
      tree,
    );
    const remote = `refs/heads/${branch}`;
    const existing = (await git(["ls-remote", "--heads", "origin", remote], tree)).stdout.trim();
    if (existing) {
      await git(["fetch", "origin", remote], tree);
      await git(["diff", "--exit-code", "FETCH_HEAD", "HEAD"], tree);
    } else await git(["push", "origin", `HEAD:${remote}`], tree);
    return await gh([
      "pr",
      "create",
      "--draft",
      "--base",
      base,
      "--head",
      branch,
      "--title",
      `data: verify changed dates from ${new URL(source).hostname} (${short})`,
      "--body-file",
      body,
    ]);
  } finally {
    await git(["worktree", "remove", "--force", tree]).catch(() => undefined);
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function publish(
  plan: { day: string; state: ScanState; results: ScanResult[] },
  statePath: string,
  capture: typeof freshCapture = freshCapture,
  baseBranch?: string,
): Promise<string> {
  const registries = await loadRegistries("registry");
  const rules = new Map(registries.flatMap(({ registry }) => registry.rules.map((rule) => [rule.id, rule])));
  const ruleRegistries = new Map(
    registries.flatMap(({ name, registry }) => registry.rules.map(({ id }) => [id, name])),
  );
  const locators = dateLocators(JSON.parse(await readFile("tools/vendor-drift/locators.json", "utf8")) as Locators);
  let openIssues: { body: string }[] | undefined;
  let issueCount = 0;
  let drafts = 0;
  const hashes = { ...plan.state.hashes };
  const summary = ["## Vendor drift", "", "| Document | Result |", "| --- | --- |"];
  for (const item of plan.results) {
    const { source, hash, drift } = item;
    const errors = [...item.errors];
    const dayChanges = drift.filter((change) => change.dayPrecision);
    if (replayTimestamp(source) && drift.length) {
      errors.push(
        "Recorded dates differ from the cited archive. Resolve the discrepancy against the source before applying the change.",
      );
    }
    if (dayChanges.length !== drift.length)
      errors.push(
        "Vendor date changed at month/year precision. A day-precision source is needed before choosing a rule date.",
      );
    let status: string = item.result;
    let retry = false;
    if (dayChanges.length && drafts < MAX_PRS && errors.length === 0) {
      const prefix = `data/vendor-drift-${documentKey(source)}-`;
      const open = JSON.parse(
        await gh(["pr", "list", "--state", "open", "--limit", "1000", "--json", "url,headRefName"]),
      ) as { url: string; headRefName: string }[];
      const existing = open.find(({ headRefName }) => headRefName.startsWith(prefix));
      if (existing) status = `[Draft already open](${existing.url})`;
      else {
        const archived = await capture(source, plan.day);
        const replay =
          archived && compare(archived.content, locators[source]!, rules, await readPolicies(locators[source]!));
        if (
          archived &&
          replay &&
          !replay.errors.length &&
          normalizedChanges(replay.drift) === normalizedChanges(drift)
        ) {
          status = `[Draft opened](${await openDraft(
            source,
            dayChanges,
            archived.capture,
            ruleRegistries,
            baseBranch ?? (await gh(["repo", "view", "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name"])),
          )})`;
          drafts++;
        } else {
          errors.push("Fresh replay did not independently verify the observed date changes.");
          retry = true;
        }
      }
    } else if (dayChanges.length && errors.length === 0) retry = true;
    if (errors.length) {
      status = "Needs review";
      if (!openIssues) {
        openIssues = JSON.parse(
          await gh([
            "issue",
            "list",
            "--search",
            '"Verify vendor locator" in:title',
            "--state",
            "open",
            "--limit",
            "11",
            "--json",
            "body",
          ]),
        ) as { body: string }[];
        issueCount = openIssues.filter(({ body }) => body.includes(ISSUE_MARKER)).length;
      }
      const marker = `${ISSUE_MARKER}${documentKey(source)} -->`;
      if (issueCount < MAX_ISSUES && !openIssues.some(({ body }) => body.includes(marker))) {
        const body = `${marker}\n\nSource <${source}>\n\n${errors.map((error) => `- ${error.replace(/[\r\n]/g, " ")}`).join("\n")}`;
        const temporary = await mkdtemp(join(tmpdir(), "ebb-vendor-issue-"));
        try {
          const bodyFile = join(temporary, "body.md");
          await writeFile(bodyFile, body);
          await gh([
            "issue",
            "create",
            "--title",
            `Verify vendor locator ${documentKey(source)} for ${new URL(source).hostname}`,
            "--body-file",
            bodyFile,
          ]);
        } finally {
          await rm(temporary, { recursive: true, force: true });
        }
        issueCount++;
      }
    }
    if (hash && !retry) hashes[source] = hash;
    summary.push(`| <${source}> | ${status} |`);
  }
  await writeFile(statePath, `${JSON.stringify({ month: plan.day.slice(0, 7), hashes }, null, 2)}\n`);
  return `${summary.join("\n")}\n`;
}

if (process.argv[1]?.endsWith("vendor-drift/publish.js")) {
  const { values } = parseArgs({ options: { plan: { type: "string" }, state: { type: "string" } } });
  if (!values.plan || !values.state) throw new Error("--plan and --state are required");
  const plan = JSON.parse(await readFile(values.plan, "utf8")) as {
    day: string;
    state: ScanState;
    results: ScanResult[];
  };
  process.stdout.write(await publish(plan, values.state));
}
