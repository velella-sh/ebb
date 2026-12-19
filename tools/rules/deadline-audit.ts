import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { defaultRuleFiles } from "../../src/rule-lint.js";
import type { LifecycleEvent, RegistryV2Rule } from "../../src/registry.js";

type DeadlineState =
  | "dated"
  | "vendor-states-no-date"
  | "vendor-gives-no-date"
  | "version-anchored"
  | "end-date-to-research"
  | "likely-no-vendor-date";

type DeadlineRule = Pick<
  RegistryV2Rule,
  | "ecosystem"
  | "endOfLifeMonth"
  | "estimated"
  | "id"
  | "event"
  | "purl"
  | "summary"
  | "sources"
  | "deadline"
  | "noDeadline"
>;

const policy = "https://velella.sh/ebb/rules/";
const workClassLinks = {
  "version-anchored": `${policy}#version-anchored`,
  "end-date-to-research": `${policy}#end-date-to-research`,
  "likely-no-vendor-date": `${policy}#likely-no-vendor-date`,
};
type WorkClass = keyof typeof workClassLinks;

function deadlineState(rule: DeadlineRule): DeadlineState {
  if (rule.deadline) return "dated";
  if (rule.noDeadline) return rule.noDeadline.reason;
  // This only prioritizes review. A recorded version mention does not verify the source or its date.
  if (
    (rule.event === "deprecated" || rule.event === "removed") &&
    /\b(?:v\d+\.\d+\.\d+|python\s+\d+\.\d+|(?:deprecated|removed|since)\s+(?:in\s+)?(?:version\s+)?\d+\.\d+)\b/i.test(
      rule.summary,
    )
  ) {
    return "version-anchored";
  }
  if (
    rule.purl.startsWith("pkg:npm/") &&
    rule.sources.some(({ url }) => /^(?:https:\/\/)(?:registry\.npmjs\.org|www\.npmjs\.com)\//i.test(url))
  ) {
    return "likely-no-vendor-date";
  }
  return "end-date-to-research";
}

function emptyTotals(): Record<DeadlineState, number> {
  return {
    dated: 0,
    "vendor-states-no-date": 0,
    "vendor-gives-no-date": 0,
    "version-anchored": 0,
    "end-date-to-research": 0,
    "likely-no-vendor-date": 0,
  };
}

function isWorkClass(state: DeadlineState): state is WorkClass {
  return Object.hasOwn(workClassLinks, state);
}

export async function auditDeadlines(root = process.cwd()) {
  const totals = emptyTotals();
  const byEcosystem: Record<
    string,
    { exactDay: number; estimatedDay: number; month: number; noDeadline: number; unresolved: number }
  > = {};
  const approximate: Array<{ id: string; reason: string; value: string; source: string }> = [];
  const byFile: Record<string, ReturnType<typeof emptyTotals>> = {};
  const unresolvedByEvent: Partial<Record<LifecycleEvent, number>> = {};
  const unresolved: Array<{
    file: string;
    id: string;
    event: LifecycleEvent;
    classification: WorkClass;
    policy: string;
    sources: string[];
  }> = [];

  for (const path of await defaultRuleFiles(root)) {
    const file = `registry/${basename(path)}`;
    const counts = (byFile[file] = emptyTotals());
    const { rules } = JSON.parse(await readFile(path, "utf8")) as { rules: DeadlineRule[] };
    for (const rule of rules) {
      const state = deadlineState(rule);
      const coverage = (byEcosystem[rule.ecosystem] ??= {
        exactDay: 0,
        estimatedDay: 0,
        month: 0,
        noDeadline: 0,
        unresolved: 0,
      });
      if (!rule.deadline) {
        if (rule.noDeadline) coverage.noDeadline++;
        else coverage.unresolved++;
      } else if (rule.endOfLifeMonth || rule.estimated) {
        if (rule.endOfLifeMonth) coverage.month++;
        else coverage.estimatedDay++;
        approximate.push({
          id: rule.id,
          reason: rule.endOfLifeMonth ? "vendor-month-only" : "vendor-estimate",
          value: rule.endOfLifeMonth ?? rule.deadline,
          source: rule.sources[0]!.url,
        });
      } else coverage.exactDay++;
      totals[state]++;
      counts[state]++;
      if (!isWorkClass(state)) continue;
      unresolvedByEvent[rule.event] = (unresolvedByEvent[rule.event] ?? 0) + 1;
      unresolved.push({
        file,
        id: rule.id,
        event: rule.event,
        classification: state,
        policy: workClassLinks[state],
        sources: rule.sources.map(({ url }) => url),
      });
    }
  }
  return { totals, byFile, byEcosystem, approximate, unresolvedByEvent, unresolved };
}

export function deadlineAuditMarkdown(report: Awaited<ReturnType<typeof auditDeadlines>>): string {
  const summary = Object.entries(report.totals).map(([state, count]) => `| ${state} | ${count} |`);
  const unresolved = report.unresolved.map(
    ({ file, id, event, classification, policy }) => `| ${file} | ${id} | ${event} | [${classification}](${policy}) |`,
  );
  return [
    "| Deadline status | Rules |",
    "| --- | ---: |",
    ...summary,
    "",
    "| Registry | Rule | Event | Review class |",
    "| --- | --- | --- | --- |",
    ...unresolved,
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const flags = new Set(process.argv.slice(2));
  if ([...flags].some((flag) => flag !== "--json" && flag !== "--require-complete")) {
    throw new Error("Usage: node dist/tools/rules/deadline-audit.js [--json] [--require-complete]");
  }
  const audit = await auditDeadlines();
  process.stdout.write(flags.has("--json") ? `${JSON.stringify(audit, null, 2)}\n` : deadlineAuditMarkdown(audit));
  if (flags.has("--require-complete") && audit.unresolved.length > 0) process.exitCode = 1;
}
