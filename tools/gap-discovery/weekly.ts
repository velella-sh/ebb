import { metric } from "../metrics/header.js";
import { readFileSync, writeFileSync, globSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { weeklyOutcomes, unmatchedTypes, type GapWeek } from "../coverage/gaps.js";
import { liveContext, httpTransport } from "../importers/kit/http.js";
import { weeklyInputs, type Discovery } from "./collect.js";
import { apply, candidatesFile, readCandidates, type Observation } from "./apply.js";
import { route, type Candidate, type Excluded } from "./route.js";
import { downloadCounts } from "./downloads.js";
import { metrics, writePage } from "./page.js";

function json(path: string) {
  return JSON.parse(readFileSync(path, "utf8"));
}
function lines(path: string, rows: unknown[]) {
  writeFileSync(path, rows.map((row) => JSON.stringify(row) + "\n").join(""));
}

export function publish(asOf: string, gaps: Discovery[], counts: Map<string, number>, observations: Observation[]) {
  const candidates: Candidate[] = [];
  const excluded: Excluded[] = [];
  for (const gap of gaps) {
    const result = route(gap, counts.get(gap.purl));
    if ("reason" in result) excluded.push(result);
    else candidates.push(result);
  }
  const tracked = apply(candidates, readCandidates(), observations, asOf);
  const snapshot = json(metrics);
  const weekly: GapWeek[] = snapshot.weekly ?? [];
  const totals = weeklyOutcomes(asOf, tracked, excluded);
  const history = [...weekly.filter((row) => row.week !== totals.week), totals].sort((a, b) =>
    a.week.localeCompare(b.week),
  );
  lines(candidatesFile, tracked);
  lines("metrics/coverage/gap-excluded.jsonl", excluded);
  writeFileSync(
    "metrics/coverage/unmatched-types.json",
    JSON.stringify(metric(unmatchedTypes(excluded)), null, 2) + "\n",
  );
  writeFileSync(
    metrics,
    JSON.stringify(
      {
        ...metric(snapshot),
        discovery: {
          asOf,
          scan: "repo-scan-2026-12-05",
          candidates: "gap-candidates.jsonl",
          excluded: "gap-excluded.jsonl",
          unmatched: "unmatched-types.json",
          identities: gaps.length,
        },
        weekly: history,
      },
      null,
      2,
    ) + "\n",
  );
  writePage(history);
  console.log(totals);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [asOf, scan, report, directory] = process.argv.slice(2);
  if (!asOf || !scan || !report || !directory)
    throw new Error("Expected day, results.jsonl, coverage-report.json and outcomes directory");
  const gaps = await weeklyInputs(scan, asOf, json(report).gaps.entries);
  const observations = globSync("**/gap-outcomes.json", { cwd: directory }).map(
    (file) => json(directory + "/" + file) as Observation,
  );
  const context = liveContext(new Date(), 10000, undefined, httpTransport({ spacing: () => 350, cap: 600 }));
  publish(asOf, gaps, await downloadCounts(gaps, context), observations);
}
