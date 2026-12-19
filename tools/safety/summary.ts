import { metric } from "../metrics/header.js";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { checkAccuracy, recordedBenchmark } from "./accuracy.js";
import { git } from "./git.js";
import type { SafetyState } from "./importer.js";
import type { ImporterSwitch } from "./switches.js";

export interface SafetySummary {
  weekEnding: string;
  autoMergedRules: number;
  rollbacks: number;
  quarantines: number;
  importersOff: number;
  baselineAgreements: number;
  baselineDisagreements: number;
  candidateAgreements: number;
  candidateDisagreements: number;
}

const start = "<!-- safety-results:start -->";
const end = "<!-- safety-results:end -->";
const labels: Array<[keyof SafetySummary, string]> = [
  ["weekEnding", "Week ending"],
  ["autoMergedRules", "Auto-merged rules"],
  ["rollbacks", "Rollbacks"],
  ["quarantines", "Quarantines"],
  ["importersOff", "Importers switched off"],
  ["baselineAgreements", "Baseline agreements"],
  ["baselineDisagreements", "Baseline disagreements"],
  ["candidateAgreements", "Current agreements"],
  ["candidateDisagreements", "Current disagreements"],
];

export function renderSafety(page: string, summary: SafetySummary) {
  const match = page.indexOf(start);
  const close = page.indexOf(end, match);
  if (match < 0 || close < 0) throw new Error("Missing safety summary markers.");
  const text = labels.map(([key, label]) => `- ${label}: ${summary[key]}`).join("\n");
  return `${page.slice(0, match)}${start}\n\n${text}\n\n${end}${page.slice(close + end.length)}`;
}

export function verifyPublishedCounts(html: string, summary: SafetySummary) {
  const items = [...html.matchAll(/<li(?:\s[^>]*)?>([^<>]*)<\/li>/giu)].map(([, item]) =>
    item!.replace(/\s+/gu, " ").trim(),
  );
  for (const [key, label] of labels) {
    const expected = `${label}: ${summary[key]}`;
    const matching = items.filter((item) => item.startsWith(`${label}: `));
    if (matching.length !== 1 || matching[0] !== expected)
      throw new Error(`Public accuracy page is missing "${expected}".`);
  }
}

function stateRecords() {
  const refs = git(["for-each-ref", "--format=%(refname)", "refs/remotes/origin/safety/state/"]).trim();
  return refs
    ? refs.split("\n").map((ref) => ({
        state: JSON.parse(git(["show", `${ref}:metrics/safety/quarantine.json`])) as SafetyState,
        switches: JSON.parse(git(["show", `${ref}:tools/importers/switches.json`])) as Record<string, ImporterSwitch>,
      }))
    : [];
}

function counts(since: string, until: string, range = "HEAD") {
  const events = git([
    "log",
    "--first-parent",
    `--since-as-filter=${since}`,
    `--until=${until}`,
    "--format=%(trailers:key=Ebb-Auto-Merged-Rules,valueonly,separator=%x2C)%x09%(trailers:key=Ebb-Data-Rollback,valueonly,separator=%x2C)",
    range,
  ]).split("\n");
  const records = stateRecords();
  let autoMergedRules = 0;
  let rollbacks = 0;
  for (const line of events) {
    const [merged, reverted] = line.split("\t");
    if (merged && /^\d+$/u.test(merged)) autoMergedRules += Number(merged);
    if (reverted && /^[a-f0-9]{40}$/u.test(reverted)) rollbacks++;
  }
  return {
    autoMergedRules,
    rollbacks,
    quarantines: records
      .flatMap(({ state }) => state.events)
      .filter(({ at, event }) => event === "held" && at >= since && at <= until).length,
    importersOff: records.flatMap(({ switches }) => Object.values(switches)).filter(({ status }) => status === "off")
      .length,
  };
}

async function generate(now = new Date()) {
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const baseline = recordedBenchmark("HEAD").counts;
  const current = await checkAccuracy("HEAD");
  const summary: SafetySummary = {
    weekEnding: now.toISOString().slice(0, 10),
    ...counts(since, now.toISOString()),
    baselineAgreements: baseline.agreements,
    baselineDisagreements: baseline.disagreements,
    candidateAgreements: current.after.agreements,
    candidateDisagreements: current.after.disagreements,
  };
  return summary;
}

async function get(url: URL) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url.href}`);
  return response.text();
}

async function checkPublic(expectedHash?: string) {
  const base = new URL("https://velella.sh/ebb/accuracy/");
  const [html, raw] = await Promise.all([get(base), get(new URL("safety.json", base))]);
  if (expectedHash && createHash("sha256").update(raw).digest("hex") !== expectedHash)
    throw new Error("Public safety JSON is not from this deployment.");
  verifyPublishedCounts(html, JSON.parse(raw) as SafetySummary);
  console.log("Public accuracy page matches the published safety summary.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, arg] = process.argv.slice(2);
  if (mode === "build") {
    const summary = await generate(arg ? new Date(arg) : undefined);
    await writeFile("metrics/safety/summary.json", `${JSON.stringify(metric(summary), null, 2)}\n`);
    const path = "docs/accuracy.md";
    await writeFile(path, renderSafety(await readFile(path, "utf8"), summary));
  } else if (mode === "public") {
    for (let attempt = 1; ; attempt++) {
      try {
        await checkPublic(arg);
        break;
      } catch (error) {
        if (attempt === 5) throw error;
        await new Promise((resolve) => setTimeout(resolve, 5_000));
      }
    }
  } else if (mode === "notes" && arg) {
    const from = git(["show", "-s", "--format=%cI", arg]).trim();
    const until = git(["show", "-s", "--format=%cI", "HEAD"]).trim();
    const utc = (value: string) => new Date(value).toISOString();
    const { autoMergedRules, rollbacks, quarantines } = counts(utc(from), utc(until), `${arg}..HEAD`);
    console.log(
      `\n### Data safety since the previous release\n\n- Auto-merged rules: ${autoMergedRules}\n- Rollbacks: ${rollbacks}\n- Quarantines: ${quarantines}`,
    );
  } else throw new Error("Usage: summary build [time] | public [sha256] | notes <previous ref>");
}
