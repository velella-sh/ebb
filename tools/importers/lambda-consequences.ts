/**
 * Lambda deprecation, function-creation block and function-update block dates, written as
 * `consequences` on the existing runtime rules in `registry/serverless.json`.
 *
 *   node dist/tools/importers/lambda-consequences.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/lambda-consequences.js --record   read the AWS pages again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { ConsequenceMilestoneDefinition } from "../../src/domain.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { writeRegistry } from "../build/registry-shards.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveContext } from "./kit/http.js";
import { renderPromotion } from "./promote.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import {
  firstTable,
  LAMBDA_RUNTIMES_URL,
  LAMBDA_SUPPORT_POLICY_URL,
  parseRuntimeTable,
  sectionAfterHeading,
  type RuntimeRow,
} from "./serverless-1.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/lambda-consequences.json";
export const RECORDING_PATH = "tests/importers/recordings/lambda-consequences/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/lambda-consequences/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/lambda-consequences.json";
export const REGISTRY_PATH = "registry/serverless.json";
const RULE_PREFIX = "serverless.aws-lambda.";
const REQUEST_CAP = 10;

export interface LambdaSelection {
  schemaVersion: "ebb.lambda-consequences.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: LambdaSelection) {
  return sha256(JSON.stringify(core));
}

const EVENTS = [
  { id: "deprecation", operation: "use", scope: "runtime", field: "deprecation", pointer: "deprecation-date" },
  {
    id: "creation-block",
    operation: "create",
    scope: "function",
    field: "creationBlock",
    pointer: "block-function-create",
  },
  {
    id: "update-block",
    operation: "update",
    scope: "function",
    field: "updateBlock",
    pointer: "block-function-update",
  },
] as const;

export interface RuntimeSchedule {
  table: "supported" | "deprecated";
  row: RuntimeRow;
}

function tableRows(html: string, heading: string): RuntimeRow[] {
  const table = firstTable(sectionAfterHeading(html, heading) ?? "");
  const rows = table ? parseRuntimeTable(table) : [];
  // A truncated or redesigned page must never replace the recorded snapshot.
  if (!rows.length || !/block function update/i.test(table!))
    throw new ImporterError(`The AWS Lambda page has no complete ${heading} table.`);
  return rows;
}

/** Joins the supported and deprecated tables on the runtime identifier. */
export async function collect(context: ImporterContext) {
  const tables = [
    ["supported", tableRows(await context.fetchText(LAMBDA_RUNTIMES_URL), "runtimes-supported")],
    ["deprecated", tableRows(await context.fetchText(LAMBDA_SUPPORT_POLICY_URL), "runtimes-deprecated")],
  ] as const;
  const schedules = new Map<string, RuntimeSchedule>();
  const conflicts = new Set<string>();
  for (const [table, rows] of tables)
    for (const row of rows) {
      const seen = schedules.get(row.identifier);
      if (!seen) schedules.set(row.identifier, { table, row });
      else if (EVENTS.some(({ field }) => seen.row[field] !== row[field])) conflicts.add(row.identifier);
    }
  for (const identifier of conflicts) schedules.delete(identifier);
  return { accessedAt: isoDate(context.now), schedules, conflicts: [...conflicts] };
}

function milestone(
  event: (typeof EVENTS)[number],
  { table, row }: RuntimeSchedule,
  date: string,
  accessedAt: string,
  prior: ConsequenceMilestoneDefinition | undefined,
): ConsequenceMilestoneDefinition {
  const revision = prior && `Revised ${accessedAt}: previously ${prior.date}.`;
  return {
    id: event.id,
    event: event.id,
    operation: event.operation,
    scope: event.scope,
    date,
    datePrecision: "day",
    // AWS calls future dates forecasts; a past date on the deprecated table has taken effect.
    projection: date > accessedAt ? "projected" : "documented",
    source: {
      title: table === "supported" ? "AWS Lambda runtimes" : "AWS Lambda runtime support policy",
      url: table === "supported" ? LAMBDA_RUNTIMES_URL : LAMBDA_SUPPORT_POLICY_URL,
      accessedAt,
      pointer: `/${table}/${row.identifier}/${event.pointer}`,
    },
    ...(revision ? { note: prior.note ? `${prior.note} ${revision}` : revision } : {}),
  };
}

/**
 * Adds or revises milestones on the existing Lambda rules. A milestone whose date did not move is kept
 * as recorded, and an empty or unreadable cell never removes one.
 */
export function applySchedules(
  registry: RegistryV2,
  { schedules, accessedAt }: Awaited<ReturnType<typeof collect>>,
  held: LambdaSelection["skippedScopes"] = [],
) {
  const changed: string[] = [];
  const skipped = new Set(held.map(({ scope }) => RULE_PREFIX + scope));
  const rules = registry.rules.map((rule): RegistryV2Rule => {
    const known = rule.id.startsWith(RULE_PREFIX) && !skipped.has(rule.id);
    const schedule = known ? schedules.get(rule.id.slice(RULE_PREFIX.length)) : undefined;
    if (!schedule) return rule;
    const current = rule.consequences ?? [];
    const next = EVENTS.flatMap((event) => {
      const prior = current.find(({ id }) => id === event.id);
      const date = schedule.row[event.field];
      if (date === undefined || prior?.date === date) return prior ? [prior] : [];
      return [milestone(event, schedule, date, accessedAt, prior)];
    });
    next.push(...current.filter(({ id }) => !EVENTS.some((event) => event.id === id)));
    if (!next.length || isDeepStrictEqual(next, current)) return rule;
    changed.push(rule.id);
    return { ...rule, consequences: next };
  });
  return { registry: { ...registry, rules }, changed };
}

export function coverageReport(
  selection: LambdaSelection,
  result: Awaited<ReturnType<typeof collect>>,
  registry: RegistryV2,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const rules = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const facts = baseline.eligibleKeys.flatMap((key) =>
    (rules.get(RULE_PREFIX + key)?.consequences ?? []).map(({ id, date }) => ({ key, event: id, date })),
  );
  const covered = new Set(facts.map(({ key }) => key));
  const unresolved = baseline.eligibleKeys.flatMap((key) => {
    const held = selection.skippedScopes.find(({ scope }) => scope === key);
    if (held) return [{ key, reason: held.reason }];
    const schedule = result.schedules.get(key);
    if (!schedule) return [{ key, reason: "No single unambiguous row on the AWS tables." }];
    return EVENTS.filter(({ field }) => schedule.row[field] === undefined).map(({ id, field }) => ({
      key,
      reason: `${id} cell is "${schedule.row[`${field}Text`] || "(empty)"}".`,
    }));
  });
  for (const key of result.schedules.keys())
    if (!baseline.eligibleKeys.includes(key))
      unresolved.push({ key, reason: "No rule in the baseline; a new rule needs its own review." });
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator: covered.size,
      denominator: baseline.eligibleKeys.length,
      growth: covered.size - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: facts,
    unresolved,
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "recorded AWS table cells", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<LambdaSelection>(SELECTION_PATH);
  const text = await readFile(REGISTRY_PATH, "utf8");
  const registry = JSON.parse(text) as RegistryV2;
  if (values.record) {
    const day = isoDate(new Date());
    const live = await scanCheckpoint(liveContext(), ".cache/lambda-consequences", day, REQUEST_CAP);
    const recorder = recordingContext(live);
    if (!applySchedules(registry, await collect(recorder.context), selection.skippedScopes).changed.length) {
      console.log("Lambda runtime schedules are unchanged.");
      return;
    }
    const recording = recorder.recording("lambda-consequences");
    await writeRecording(RECORDING_PATH, recording);
    selection.capturedAt = recording.recordedAt;
    selection.inputs = (await readRecording(RECORDING_PATH)).responses.map(({ url, body }) => ({
      url,
      accessedAt: recording.recordedAt,
      sha256: sha256(body!),
      pointer: url === LAMBDA_RUNTIMES_URL ? "#runtimes-supported" : "#runtimes-deprecated",
    }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording));
  const second = await collect(replayContext(recording));
  const applied = applySchedules(registry, first, selection.skippedScopes);
  if (applied.changed.length) writeRegistry(REGISTRY_PATH, renderPromotion(text, applied.registry, applied.changed));
  const report = coverageReport(
    selection,
    first,
    applied.registry,
    await json(BASELINE_PATH),
    isDeepStrictEqual(first, second) &&
      !applySchedules(applied.registry, second, selection.skippedScopes).changed.length,
  );
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
  // The workflow replays the evidence gates for exactly these rules.
  console.log(applied.changed.join(" "));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
