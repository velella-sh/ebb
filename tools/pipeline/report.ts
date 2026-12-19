import { metricItems } from "../metrics/header.js";
import { metric } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { type RunRecord, readMonths } from "./collect.js";
import type { FixRecord } from "./fixes.js";

export const start = "<!-- pipeline-health:start -->";
export const end = "<!-- pipeline-health:end -->";

export interface WeeklySummary {
  weekEnding: string;
  pipelines: { workflow: string; runs: number; successRate: number; reruns: number; medianSeconds: number }[];
  automaticFixes: number;
  importersOff: { importer: string; reason: string }[];
}

export function summarizeWeek(
  runs: RunRecord[],
  fixes: FixRecord[],
  off: { importer: string; reason: string }[],
  now: Date,
): WeeklySummary {
  const since = now.getTime() - 7 * 86_400_000;
  const recent = runs.filter((r) => Date.parse(r.startedAt) > since && r.status === "completed");
  const names = [...new Set(recent.map((r) => r.workflow))].sort();
  return {
    weekEnding: now.toISOString().slice(0, 10),
    pipelines: names.map((workflow) => {
      const own = recent.filter((r) => r.workflow === workflow);
      const durations = own.map((r) => r.durationSeconds).sort((a, b) => a - b);
      return {
        workflow,
        runs: own.length,
        successRate: Math.round((own.filter((r) => r.conclusion === "success").length / own.length) * 1000) / 10,
        reruns: own.filter((r) => r.attempt > 1).length,
        medianSeconds: durations[Math.floor(durations.length / 2)] ?? 0,
      };
    }),
    automaticFixes: fixes.length,
    importersOff: [...off].sort((a, b) => a.importer.localeCompare(b.importer, "en")),
  };
}

export function renderSummary(summary: WeeklySummary): string {
  const rows = summary.pipelines.map(
    (p) => `| ${p.workflow} | ${p.runs} | ${p.successRate}% | ${p.reruns} | ${p.medianSeconds} |`,
  );
  const off = summary.importersOff.length
    ? summary.importersOff.map((o) => `- \`${o.importer}\`: ${o.reason}`).join("\n")
    : "- None.";
  return [
    `## Pipeline health`,
    ``,
    `Week ending ${summary.weekEnding}, built from the GitHub Actions runs API and importer output.`,
    ``,
    `| Pipeline | Runs | Success | Reruns | Median seconds |`,
    `| --- | ---: | ---: | ---: | ---: |`,
    ...rows,
    ``,
    `Automatic fixes this week: ${summary.automaticFixes}.`,
    ``,
    `Importers switched off:`,
    ``,
    off,
  ].join("\n");
}

/** Replaces the block between the markers, or appends it when the page has none yet. */
export function insertSummary(page: string, block: string): string {
  const wrapped = `${start}\n${block}\n${end}`;
  const from = page.indexOf(start);
  const to = page.indexOf(end);
  if (from === -1 && to === -1) return `${page.replace(/\n*$/u, "\n")}\n${wrapped}\n`;
  if (from === -1 || to < from) throw new Error("The pipeline health markers are unbalanced.");
  return `${page.slice(0, from)}${wrapped}${page.slice(to + end.length)}`;
}

export async function main(): Promise<number> {
  const runs = await readMonths("metrics/pipeline");
  const switches = JSON.parse(await readFile("tools/importers/switches.json", "utf8")) as Record<
    string,
    { status: string; reason: string }
  >;
  const off = Object.entries(switches)
    .filter(([, s]) => s.status === "off")
    .map(([importer, s]) => ({ importer, reason: s.reason }));
  const fixes = await readFile("metrics/pipeline/fixes.json", "utf8").then(
    (text) => metricItems(text) as FixRecord[],
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return [] as FixRecord[];
    },
  );
  const summary = summarizeWeek(runs, fixes, off, new Date());
  await writeFile("metrics/pipeline/summary.json", `${JSON.stringify(metric(summary), null, 2)}\n`);
  const page = await readFile("docs/data-releases.md", "utf8");
  await writeFile("docs/data-releases.md", insertSummary(page, renderSummary(summary)));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(`${(error as Error).message}\n`);
      process.exit(1);
    },
  );
}
