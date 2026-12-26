import { writeRegistry } from "../build/registry-shards.js";
import { ruleLink } from "../release/data-changelog.js";
import { metric } from "../metrics/header.js";
import { liveContext } from "./kit/http.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { RegistryV2Rule } from "../../src/registry.js";
import { loadRegistries } from "../sources/check-sources.js";
import { storeDeclarationWithdrawal } from "../sources/refresh-retirement.js";
import { type DeclaredIndexEntry, planWithdrawals, readDeclarationIndex, type Withdrawal } from "./declared-index.js";
import { promoteDeclared, type DeclaredPromotion } from "./declared-promote.js";
import type { DraftRegistry } from "./types.js";

const WEEKLY = "metrics/declared/weekly.json";

/** The Monday of the ISO week, so reruns in one week replace each other. */
function weekOf(day: string) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

/** Record how many projects publish a valid declaration this week. */
export async function recordWeeklyCount(root: string, entries: readonly DeclaredIndexEntry[], day: string) {
  const path = join(root, WEEKLY);
  const current = await readFile(path, "utf8").then(
    (raw) => JSON.parse(raw) as { schemaVersion: string; weeks: { week: string; projects: number }[] },
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return { schemaVersion: "ebb.declared-weekly.v1", weeks: [] };
    },
  );
  const week = weekOf(day);
  const projects = entries.filter(({ validation }) => validation === "valid").length;
  const weeks = [...current.weeks.filter((entry) => entry.week !== week), { week, projects }].sort((a, b) =>
    a.week.localeCompare(b.week),
  );
  await mkdir(join(root, "metrics/declared"), { recursive: true });
  await writeFile(path, `${JSON.stringify(metric({ ...current, weeks }), null, 2)}\n`);
  return projects;
}

/** Retire the rules a dropped declaration alone supported. Rules with other sources are left for their own refresh. */
export async function retireDeclared(root: string, withdrawal: Withdrawal, day: string) {
  const retired: string[] = [];
  const kept: string[] = [];
  for (const { registry } of await loadRegistries(join(root, "registry"))) {
    const owned = registry.rules.filter(
      (rule) => rule.purl === withdrawal.component && rule.provenance.importer === "declared",
    );
    const removable = owned.filter((rule) =>
      rule.sources.every(({ url }) => url.startsWith("https://raw.githubusercontent.com/")),
    );
    kept.push(...owned.filter((rule) => !removable.includes(rule)).map(({ id }) => id));
    if (!removable.length) continue;
    for (const rule of removable) {
      await storeDeclarationWithdrawal(root, rule, withdrawal.previous, { commit: withdrawal.commit, day });
    }
    const gone = new Set(removable.map(({ id }) => id));
    const path = join(root, "registry", `${registry.ecosystem}.json`);
    const file = JSON.parse(await readFile(path, "utf8"));
    file.rules = (file.rules as RegistryV2Rule[]).filter(({ id }) => !gone.has(id));
    writeRegistry(path, `${JSON.stringify(file, null, 2)}\n`);
    const casePath = join(root, "cases", `${registry.ecosystem}.json`);
    const cases = await readFile(casePath, "utf8").then(
      (raw) => JSON.parse(raw) as { cases: { rules: string[] }[] },
      () => undefined,
    );
    if (cases) {
      for (const entry of cases.cases) entry.rules = entry.rules.filter((id) => !gone.has(id));
      await writeFile(casePath, `${JSON.stringify(cases, null, 2)}\n`);
    }
    const changelog = join(root, "DATA-CHANGELOG.md");
    const text = await readFile(changelog, "utf8");
    const message = `${removable
      .map(
        (rule) =>
          `- **Removed** ${ruleLink(rule.id)} after ${withdrawal.component} stopped publishing a lifecycle declaration (not found on ${withdrawal.previous.day} and ${day}).`,
      )
      .join("\n")}`;
    const heading = "## Automated lifecycle refreshes";
    await writeFile(
      changelog,
      text.includes(heading)
        ? text.replace(heading, `${heading}\n\n${message}`)
        : text.replace("\n---\n", `\n---\n\n${heading}\n\n${message}\n`),
    );
    retired.push(...gone);
  }
  return { retired, kept };
}

export interface DeclaredRunResult extends DeclaredPromotion {
  withdrawn: string[];
  kept: string[];
  projects: number;
  entries: number;
}

/**
 * One automatic run after drafting: promote through the gates, update the index, retire dropped
 * declarations and record the weekly count. Gate failures are reported, never bypassed.
 */
export async function runDeclared(options: {
  root: string;
  drafts: DraftRegistry;
  today: string;
  fetchText(url: string): Promise<string>;
}): Promise<DeclaredRunResult> {
  const { root, drafts, today } = options;
  const promotion = await promoteDeclared(options);
  const entries = await readDeclarationIndex(root);
  const plan = planWithdrawals(entries, drafts.declarationEntries ?? [], drafts.declarationsAbsent ?? [], today);
  const withdrawn: string[] = [];
  const kept: string[] = [];
  for (const withdrawal of plan.withdrawals) {
    const outcome = await retireDeclared(root, withdrawal, today);
    withdrawn.push(...outcome.retired);
    kept.push(...outcome.kept);
  }
  await writeFile(
    join(root, "registry", "declared.json"),
    `${JSON.stringify({ schemaVersion: "ebb.declared.v1", entries: plan.entries }, null, 2)}\n`,
  );
  const projects = await recordWeeklyCount(root, plan.entries, today);
  return { ...promotion, withdrawn, kept, projects, entries: plan.entries.length };
}

async function main(draftFile?: string, summaryFile?: string) {
  if (!draftFile) throw new Error("Usage: declared-run <drafts.json> [summary.md]");
  const drafts = JSON.parse(await readFile(draftFile, "utf8")) as DraftRegistry;
  if (drafts.importer !== "declared") throw new Error("Expected drafts from the declaration importer.");
  const context = liveContext();
  const result = await runDeclared({
    root: process.cwd(),
    drafts,
    today: new Date().toISOString().slice(0, 10),
    fetchText: (url) => context.fetchText(url, { redirect: "error" }),
  });
  const failed = Object.entries(result.failed);
  const lines = [
    "### Maintainer declarations",
    "",
    `- Projects with a valid declaration: ${result.projects}`,
    `- Rules promoted: ${result.promoted.length}`,
    `- Rules held by a gate: ${failed.length}`,
    `- Rules retired after the declaration was dropped: ${result.withdrawn.length}`,
    ...failed.map(
      ([id, gates]) =>
        `  - \`${id}\`: ${Object.entries(gates)
          .map(([gate, reason]) => `${gate} (${reason})`)
          .join("; ")}`,
    ),
    ...(drafts.notes ?? []).map((note) => `- ${note}`),
    "",
  ].join("\n");
  if (summaryFile) await writeFile(summaryFile, lines);
  process.stdout.write(lines);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv[2], process.argv[3]).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
