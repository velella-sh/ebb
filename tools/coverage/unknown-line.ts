/** Measure the older-version gap: versions before a component's oldest finished line must not answer ok. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeOldestFinishedLine, check, normalizeVersionInput, rulesIndex } from "../../src/check.js";
import { purlIdentity } from "../../src/purl.js";
import { isComponentRule, type LifecycleEvent, type RegistryV2Rule } from "../../src/registry.js";

export const UNKNOWN_LINE_AS_OF = "2026-12-25";

const FINISHED_LINE_EVENTS: ReadonlySet<LifecycleEvent> = new Set([
  "end-of-life",
  "end-of-support",
  "removed",
  "end-of-extended-support",
]);

// ELF-MATCH-08: choose a reproducible version before every finished lower bound.
const PROBES = ["0.0.0-0", "0.0.0.a", "0.0.0a0", "0.dev0", "0.0.0", "0", "v0.0.0-0", "v0.0.0", "0.0.0-alpha", "!"];

export interface UnknownLineEntry {
  purl: string;
  version: string;
}

export interface UnknownLineResult {
  asOf: string;
  cohort: number;
  skipped: number;
  statuses: Record<string, number>;
  ok: number;
}

export function buildCohort(index: ReadonlyMap<string, readonly RegistryV2Rule[]>): {
  entries: UnknownLineEntry[];
  skipped: string[];
} {
  const entries: UnknownLineEntry[] = [];
  const skipped: string[] = [];
  for (const purl of [...index.keys()].sort()) {
    const rules = index.get(purl) ?? [];
    const finished = rules.filter(({ event }) => FINISHED_LINE_EVENTS.has(event));
    if (finished.length === 0) continue;
    const version = PROBES.find((candidate) => {
      try {
        return beforeOldestFinishedLine(finished, candidate, normalizeVersionInput(candidate));
      } catch {
        return false;
      }
    });
    if (version === undefined) skipped.push(purl);
    else entries.push({ purl, version });
  }
  return { entries, skipped };
}

export function buildCohortFromRules(rules: readonly RegistryV2Rule[]): {
  entries: UnknownLineEntry[];
  skipped: string[];
} {
  const index = new Map<string, RegistryV2Rule[]>();
  for (const rule of rules) {
    if (!isComponentRule(rule)) continue;
    const identity = purlIdentity(rule.purl);
    const bucket = index.get(identity);
    if (bucket) bucket.push(rule);
    else index.set(identity, [rule]);
  }
  return buildCohort(index);
}

export function runCohort(
  entries: readonly UnknownLineEntry[],
  checkVersion: (purl: string, version: string, asOf: string) => { status: string },
): UnknownLineResult {
  const statuses: Record<string, number> = {};
  for (const { purl, version } of entries) {
    const status = checkVersion(purl, version, UNKNOWN_LINE_AS_OF).status;
    statuses[status] = (statuses[status] ?? 0) + 1;
  }
  return {
    asOf: UNKNOWN_LINE_AS_OF,
    cohort: entries.length,
    skipped: 0,
    statuses,
    ok: statuses.ok ?? 0,
  };
}

export function runUnknownLineCohort(): UnknownLineResult {
  const { entries, skipped } = buildCohort(rulesIndex());
  return { ...runCohort(entries, check), skipped: skipped.length };
}

export function readBaseline(): {
  schemaVersion: string;
  measuredAt: string;
  commit: string | null;
  packageVersion: string;
  cohort: number;
  ok: number;
  statuses: Record<string, number>;
} {
  return JSON.parse(readFileSync("metrics/coverage/unknown-line.json", "utf8"));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const result = runUnknownLineCohort();
  const baseline = readBaseline();
  console.log(
    JSON.stringify({ ...result, baseline: { packageVersion: baseline.packageVersion, ok: baseline.ok } }, null, 2),
  );
  if (result.ok > 0) process.exitCode = 1;
}
