import { shardPath, writeRegistry } from "../build/registry-shards.js";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Ajv2020 } from "ajv/dist/2020.js";

import type { Provenance, RegistryV2Rule } from "../../src/registry.js";
import { isIsoDate } from "../../src/registry.js";
import {
  captureDay,
  matchesCaptureSource,
  replayTimestamp,
  validCaptureTimestamp,
} from "../sources/archive-reference.js";
import {
  evaluateJsonPointer,
  fetchObservation,
  HostRateLimiter,
  isBotChallenge,
  loadRegistries,
  SOURCE_CHECK_SCHEMA,
  type SourceLock,
  type SourceObservation,
  type SourceReport,
} from "../sources/check-sources.js";
import { renderPromotion } from "../importers/promote.js";
import { matchingRules, readCases } from "./rule-cases.js";
import { containsDate } from "../sources/source-date.js";
import { isMachineTool } from "../rule-checks/trail.js";
import { importGateRecording } from "../rule-checks/machine/recording.js";
import { writeMachineTrails } from "../rule-checks/machine/backfill.js";
import { execFileSync } from "node:child_process";

type Entry = NonNullable<Provenance["checks"]>[number];
type Result = Entry["result"];
type Outcome = { result: Result; at: string };
const DAY_MS = 86_400_000;

function age(at: string, today: string): number {
  return (Date.parse(today) - Date.parse(at.slice(0, 10))) / DAY_MS;
}

function fresh(at: string, today: string): boolean {
  const days = age(at, today);
  return days >= 0 && days < 7;
}

function outcome(result: Result, at: string): Outcome {
  return { result, at };
}

function reachability(observation: SourceObservation | undefined): Result {
  if (!observation || isBotChallenge(observation)) return "skipped";
  return observation.status !== null && observation.status >= 200 && observation.status < 300 ? "pass" : "fail";
}

function findDate(
  source: RegistryV2Rule["sources"][number],
  rule: RegistryV2Rule,
  observation?: SourceObservation,
): Result {
  if (!rule.deadline || reachability(observation) !== "pass" || !observation?.contentSnippet) return "skipped";
  if (!source.pointer) return containsDate(observation.contentSnippet, rule.deadline) ? "pass" : "fail";
  try {
    const actual = evaluateJsonPointer(JSON.parse(observation.contentSnippet), source.pointer);
    return actual === rule.deadline ? "pass" : "fail";
  } catch {
    return "fail";
  }
}

function waybackCapture(archiveUrl: string | undefined, source: string): string | undefined {
  const timestamp = replayTimestamp(archiveUrl);
  const original = archiveUrl?.replace(/^https:\/\/web\.archive\.org\/web\/\d{14}(?:[a-z]{2}_)?\//u, "");
  if (!timestamp || !original || !validCaptureTimestamp(timestamp)) return undefined;
  try {
    return matchesCaptureSource(new URL(source), new URL(original)) ? timestamp : undefined;
  } catch {
    return undefined;
  }
}

function archiveResult(source: RegistryV2Rule["sources"][number], observation?: SourceObservation): Result {
  const expected = waybackCapture(source.archiveUrl, source.url);
  if (!expected || !observation) return "skipped";
  if (source.archivedAt !== captureDay(expected)) return "fail";
  if (reachability(observation) !== "pass") return reachability(observation);
  const returned = waybackCapture(observation.finalUrl ?? undefined, source.url);
  return returned === expected ? "pass" : "fail";
}

function aggregate(values: Outcome[], today: string, requireEvery: boolean): Outcome {
  const result = requireEvery
    ? values.some((value) => value.result === "fail")
      ? "fail"
      : values.length > 0 && values.every((value) => value.result === "pass")
        ? "pass"
        : "skipped"
    : values.some((value) => value.result === "pass")
      ? "pass"
      : values.some((value) => value.result === "fail")
        ? "fail"
        : "skipped";
  const dates = values
    .filter((value) => value.result === result)
    .map((value) => value.at)
    .sort();
  return outcome(result, dates[0] ?? today);
}

interface Evidence {
  today: string;
  report?: SourceReport | undefined;
  lock?: SourceLock | undefined;
  observations?: ReadonlyMap<string, SourceObservation> | undefined;
}

export function evidenceChecks(rule: RegistryV2Rule, evidence: Evidence, tool: string): Entry[] {
  const { today, lock, observations } = evidence;
  const report = evidence.report && fresh(evidence.report.checkedAt, today) ? evidence.report : undefined;
  const checkedAt = report?.checkedAt.slice(0, 10) ?? today;
  const contains = (rows: readonly { url: string; ruleIds: string[] }[] | undefined, url: string) =>
    rows?.some((row) => row.url === url && row.ruleIds.includes(rule.id)) === true;
  const reach: Outcome[] = [];
  const dates: Outcome[] = [];
  const archives: Outcome[] = [];
  for (const source of rule.sources) {
    const { url, archiveUrl } = source;
    const observation = observations?.get(url);
    const saved = lock?.sources[url];
    let reachable = outcome(reachability(observation), today);
    if (!observation) {
      if (contains(report?.unreachable, url) || contains(report?.["archived-only"], url)) {
        reachable = outcome("fail", checkedAt);
      } else if (contains(report?.blocked, url)) {
        reachable = outcome("skipped", checkedAt);
      } else if (
        report?.reachableSources?.includes(url) ||
        contains(report?.changed, url) ||
        contains(report?.unrecorded, url)
      ) {
        reachable = outcome("pass", checkedAt);
      } else if (saved?.status === "ok" && fresh(saved.checkedAt, today)) {
        reachable = outcome("pass", saved.checkedAt);
      }
    }
    reach.push(reachable);

    const dateChanged = report?.["date-changed"]?.filter(
      (row) => row.expected === rule.deadline && row.pointer === source.pointer,
    );
    const dateMissing = report?.["date-missing"]?.filter((row) => row.deadline === rule.deadline);
    const dateResult = findDate(source, rule, observation);
    const matched = report?.matchedDates?.some(
      ({ url: reportedUrl, ruleId, deadline, pointer }) =>
        reportedUrl === url && ruleId === rule.id && deadline === rule.deadline && pointer === source.pointer,
    );
    dates.push(
      dateResult !== "skipped" || observation
        ? outcome(dateResult, today)
        : contains(dateChanged, url) || contains(dateMissing, url)
          ? outcome("fail", checkedAt)
          : matched
            ? outcome("pass", checkedAt)
            : outcome("skipped", today),
    );
    archives.push(outcome(archiveResult(source, archiveUrl ? observations?.get(archiveUrl) : undefined), today));
  }
  return [
    { check: "source-reachable", ...aggregate(reach, today, true), tool },
    { check: "date-on-source", ...aggregate(dates, today, false), tool },
    { check: "archive-verified", ...aggregate(archives, today, true), tool },
  ];
}

export function refreshChecks(rule: RegistryV2Rule, entries: readonly Entry[], today: string, window: number): Entry[] {
  const previous = rule.provenance.checks ?? [];
  const machine = previous.filter(({ tool }) => isMachineTool(tool));
  const replaced = new Map(previous.filter(({ tool }) => !isMachineTool(tool)).map((entry) => [entry.check, entry]));
  for (const entry of entries) {
    const current = replaced.get(entry.check);
    const machineEntry = machine.find(({ check }) => check === entry.check);
    // The source report can flag a change without duplicating a gate's existing result.
    if (!current && machineEntry && (entry.at < machineEntry.at || entry.result === machineEntry.result)) continue;
    if (
      entry.result !== "skipped" &&
      (!current ||
        (entry.at >= current.at && (entry.result !== current.result || age(current.at, today) >= window / 2)))
    )
      replaced.set(entry.check, entry);
  }
  return [...replaced.values(), ...machine];
}

async function observeSources(rules: readonly RegistryV2Rule[]): Promise<Map<string, SourceObservation>> {
  const targets = new Set<string>();
  for (const rule of rules)
    for (const source of rule.sources) {
      targets.add(source.url);
      if (source.archiveUrl && waybackCapture(source.archiveUrl, source.url)) targets.add(source.archiveUrl);
    }
  const iterator = targets.values();
  const observations = new Map<string, SourceObservation>();
  const limiter = new HostRateLimiter(1);
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (const url of iterator) {
        const release = await limiter.acquire(url);
        try {
          observations.set(url, await fetchObservation(url, 15_000, 2, undefined, true));
        } finally {
          release();
        }
      }
    }),
  );
  return observations;
}

export async function writeReviewTrails(
  root: string,
  options: {
    today: string;
    ids?: readonly string[];
    report?: SourceReport;
    live?: boolean;
    refresh?: boolean;
    write?: boolean;
    revision?: string;
  },
) {
  const { today, ids, report, live, refresh, write } = options;
  if (!isIsoDate(today)) throw new Error("Provide a UTC day in YYYY-MM-DD.");
  if (report && (report.schemaVersion !== SOURCE_CHECK_SCHEMA || !fresh(report.checkedAt, today))) {
    throw new Error("Provide a source report less than seven days old.");
  }

  const registries = await loadRegistries(join(root, "registry"));
  const rules = registries.flatMap(({ registry }) => registry.rules);
  const selected = ids?.length ? rules.filter(({ id }) => ids.includes(id)) : rules;
  if (ids?.some((id) => !selected.some((rule) => rule.id === id))) throw new Error("A requested rule ID is missing.");
  const revision =
    options.revision ??
    (JSON.parse(await readFile(new URL("../../../package.json", import.meta.url), "utf8")).version as string);
  const tool = `review-trail@${revision}`;
  const schema = JSON.parse(await readFile(new URL("../../../schemas/rule.v2.schema.json", import.meta.url), "utf8"));
  const valid = new Ajv2020().compile(schema);
  const lock: SourceLock | undefined = await readFile(join(root, "registry", "sources.lock.json"), "utf8").then(
    (raw) => JSON.parse(raw) as SourceLock,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    },
  );
  const observations = live ? await observeSources(selected) : undefined;
  const selectedIds = new Set(selected.map(({ id }) => id));
  const outcomes = new Map<string, Result>();
  if (!refresh) {
    for (const cases of (await readCases(root, true)).values())
      for (const item of cases) {
        const matched = matchingRules(rules, item.purl, item.version, item.scope, item.symbol);
        const expected = [...item.rules].sort();
        const passed = JSON.stringify(matched) === JSON.stringify(expected);
        for (const id of new Set([...matched, ...expected])) {
          if (selectedIds.has(id) && outcomes.get(id) !== "fail") outcomes.set(id, passed ? "pass" : "fail");
        }
      }
  }

  const summary: Record<string, Record<Result, number>> = {};
  const failures: { id: string; checks: Entry["check"][] }[] = [];
  const changed: string[] = [];
  for (const { name, registry } of registries) {
    const counts = { pass: 0, fail: 0, skipped: 0 };
    const updated: string[] = [];
    for (const rule of registry.rules) {
      if (!selectedIds.has(rule.id)) continue;
      const evidence = evidenceChecks(rule, { today, report, lock, observations }, tool);
      const entries: Entry[] = refresh
        ? refreshChecks(rule, evidence, today, registry.freshness?.maxReviewAgeDays ?? 365)
        : [
            { check: "schema", result: valid(rule) ? "pass" : "fail", at: today, tool },
            { check: "rule-cases", result: outcomes.get(rule.id) ?? "skipped", at: today, tool },
            ...evidence,
            ...(rule.provenance.checks ?? []).filter(
              ({ check }) => check === "second-source" || check === "vendor-drift",
            ),
          ];
      for (const entry of entries) counts[entry.result]++;
      const failed = entries.filter(({ result }) => result === "fail").map(({ check }) => check);
      if (failed.length) failures.push({ id: rule.id, checks: failed });
      const recorded = refresh ? entries : entries.filter(({ result }) => result !== "skipped");
      if (JSON.stringify(rule.provenance.checks ?? []) === JSON.stringify(recorded)) continue;
      rule.provenance.checks = recorded;
      updated.push(rule.id);
    }
    if (!updated.length) continue;
    const path = `registry/${basename(name)}.json`;
    changed.push(path);
    summary[path] = counts;
    if (write) {
      const file = join(root, path);
      writeRegistry(file, renderPromotion(await readFile(file, "utf8"), registry, updated));
    }
  }
  return { changed, summary, failures };
}

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      report: { type: "string" },
      live: { type: "boolean" },
      revision: { type: "string" },
      refresh: { type: "boolean" },
      write: { type: "boolean" },
      baseline: { type: "boolean" },
      "migrate-confidence": { type: "boolean" },
      at: { type: "string" },
      base: { type: "string" },
      recording: { type: "string" },
    },
    allowPositionals: true,
  });
  if (values["migrate-confidence"] && (!values.baseline || values.refresh || values.report || values.live)) {
    throw new Error("--migrate-confidence requires an offline --baseline run.");
  }
  const today = values.at ?? new Date().toISOString().slice(0, 10);
  if (!values.refresh && !values.report && !values.live) {
    const existingIds = new Set<string>();
    const root = process.cwd();
    const base = values.base ?? "origin/main";
    if (values.recording) {
      if (!values.write || values.baseline) throw new Error("--recording requires --write and specific rule IDs.");
      await importGateRecording(root, values.recording, positionals);
    }
    if (!values.baseline) {
      const paths = execFileSync("git", ["ls-tree", "-r", "--name-only", base, "registry"], {
        cwd: root,
        encoding: "utf8",
      })
        .split("\n")
        .filter((file) => shardPath.test(file) || /^registry\/[^/]+\.json$/.test(file));
      for (const path of paths) {
        const previous = JSON.parse(
          execFileSync("git", ["show", `${base}:${path}`], {
            cwd: root,
            encoding: "utf8",
            maxBuffer: 16 * 1024 * 1024,
          }),
        ) as { rules?: RegistryV2Rule[] };
        for (const { id } of previous.rules ?? []) existingIds.add(id);
      }
    }
    const result = await writeMachineTrails(root, {
      today,
      ids: positionals,
      existingIds,
      ...(values["migrate-confidence"] ? { migrateConfidence: true } : {}),
      ...(values.write ? { write: true } : {}),
      ...(values.baseline ? { baseline: true } : {}),
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const report = values.report ? (JSON.parse(await readFile(values.report, "utf8")) as SourceReport) : undefined;
  const result = await writeReviewTrails(process.cwd(), {
    today,
    ids: positionals,
    ...(values.revision ? { revision: values.revision } : {}),
    ...(report ? { report } : {}),
    ...(values.live ? { live: true } : {}),
    ...(values.refresh ? { refresh: true } : {}),
    ...(values.write ? { write: true } : {}),
  });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
