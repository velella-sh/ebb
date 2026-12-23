import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { promisify } from "node:util";
import { replayTimestamp } from "../sources/archive-reference.js";
import { loadRegistries } from "../sources/check-sources.js";
import { generatePredictions, predictionFile } from "../predict/generate.js";
import { captureBody, evidenceReader, verifyRefresh } from "../sources/refresh-evidence.js";
import { limitFor } from "../safety/budget.js";
import { compare, type Drift } from "./compare.js";
import { type Locators, dateLocators } from "./locator.js";
import { documentKey, freshCapture, prBody, updateDraftFiles, type Capture } from "./propose.js";
import { type ScanResult, type ScanState, readPolicies } from "./scan.js";

const run = promisify(execFile);
const git = (args: string[], cwd?: string) => run("git", args, { cwd });
const MAX_PRS = 3;

function normalizedChanges(changes: readonly Drift[]): string {
  return JSON.stringify(changes.map(({ target, observed }) => [target.ruleId, target.releaseLine, observed]).sort());
}

async function publishDates(
  source: string,
  changes: readonly Drift[],
  archive: Capture,
  content: string,
  ruleRegistries: ReadonlyMap<string, string>,
): Promise<string> {
  const short = documentKey(source);
  const temporary = await mkdtemp(join(tmpdir(), "ebb-vendor-drift-"));
  const tree = join(temporary, "tree");
  try {
    await git(["worktree", "add", "--detach", tree, "HEAD"]);
    await symlink(resolve("node_modules"), join(tree, "node_modules"));
    await updateDraftFiles(tree, source, changes, archive, ruleRegistries);
    const registries = await loadRegistries(join(tree, "registry"));
    const ids = new Set(changes.map(({ target }) => target.ruleId));
    const candidates = registries.flatMap(({ registry }) => {
      const selected = registry.rules.filter(({ id }) => ids.has(id));
      if (selected.length > limitFor("changed", registry.rules.length))
        throw new Error(`Vendor drift exceeds the safety budget for ${registry.ecosystem}`);
      return selected;
    });
    const observe = evidenceReader(archive.day);
    const captures = new Map([[archive.url, captureBody(archive.url, content, archive.day)]]);
    for (const rule of candidates)
      for (const evidence of rule.sources) {
        const live = await observe(evidence.url);
        if (!live) throw new Error(`Source could not be verified: ${evidence.url}`);
        captures.set(evidence.url, live);
      }
    const result = await verifyRefresh(tree, candidates, archive.day, captures);
    if (!result.passed) throw new Error(JSON.stringify(result.gates));
    await writeFile(join(tree, predictionFile), await generatePredictions(tree));
    const changelogPath = join(tree, "DATA-CHANGELOG.md");
    const changelog = await readFile(changelogPath, "utf8");
    const heading = "## Automated lifecycle refreshes";
    const notes = changes
      .map(
        ({ target, previous, observed }) =>
          `- **Changed** [\`${target.ruleId}\`](https://velella.sh/ebb/api/v1/rules/${target.ruleId}.json) (${target.line}) from ${previous ?? "no recorded date"} to ${observed}. [Vendor evidence](${source})`,
      )
      .join("\n");
    const updated = changelog.includes(heading)
      ? changelog.replace(heading, () => `${heading}\n\n${notes}`)
      : changelog.replace("\n---\n", () => `\n---\n\n${heading}\n\n${notes}\n`);
    await writeFile(changelogPath, updated);
    const body = join(temporary, "body.md");
    await writeFile(body, prBody(source, changes, archive));
    return (
      await run(
        process.execPath,
        ["--experimental-strip-types", resolve("tools/safety/publish-refresh.ts"), `vendor-drift-${short}`, body],
        {
          cwd: tree,
        },
      )
    ).stdout.trim();
  } finally {
    await git(["worktree", "remove", "--force", tree]).catch(() => undefined);
    await rm(temporary, { recursive: true, force: true });
  }
}

export async function publish(
  plan: { day: string; state: ScanState; results: ScanResult[] },
  statePath: string,
  capture: typeof freshCapture = freshCapture,
): Promise<string> {
  const registries = await loadRegistries("registry");
  const rules = new Map(registries.flatMap(({ registry }) => registry.rules.map((rule) => [rule.id, rule])));
  const ruleRegistries = new Map(
    registries.flatMap(({ name, registry }) => registry.rules.map(({ id }) => [id, name])),
  );
  const locators = dateLocators(JSON.parse(await readFile("tools/vendor-drift/locators.json", "utf8")) as Locators);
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
      try {
        const archived = await capture(source, plan.day);
        const replay =
          archived && compare(archived.content, locators[source]!, rules, await readPolicies(locators[source]!));
        if (
          !archived ||
          !replay ||
          replay.errors.length ||
          normalizedChanges(replay.drift) !== normalizedChanges(drift)
        )
          throw new Error("Fresh replay did not independently verify the observed date changes.");
        const observe = evidenceReader(plan.day);
        for (const { target, observed } of dayChanges) {
          const rule = rules.get(target.ruleId)!;
          for (const citation of rule.sources) {
            const selectors = (locators[citation.url] ?? []).flatMap((locator) => {
              const targets = locator.targets.filter(
                (other) => other.ruleId === target.ruleId && other.releaseLine === target.releaseLine,
              );
              return targets.length ? [{ ...locator, targets }] : [];
            });
            const live = await observe(citation.url);
            if (!live || !selectors.length) throw new Error(`Cannot corroborate ${rule.id} on ${citation.url}`);
            const check = compare(live.body, selectors, rules, await readPolicies(selectors));
            if (
              check.errors.length ||
              !check.drift.length ||
              check.drift.some((change) => !change.dayPrecision || change.observed !== observed)
            )
              throw new Error(`Citations disagree about the date for ${rule.id}`);
          }
        }
        status = `[Auto-merge requested](${await publishDates(
          source,
          dayChanges,
          archived.capture,
          archived.content,
          ruleRegistries,
        )})`;
        drafts++;
        retry = true; // An open PR does not establish that the new deadline is on main.
      } catch (error) {
        errors.push((error as Error).message);
        retry = true;
      }
    } else if (dayChanges.length && errors.length === 0) retry = true;
    if (errors.length) {
      status = errors.map((message) => message.replace(/[\r\n]+/g, " ").replaceAll("|", "&#124;")).join("; ");
      retry = true;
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
