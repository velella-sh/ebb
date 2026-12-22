/**
 * Hackage package deprecations and declared successors as rules in `registry/haskell.json`. Preferred
 * version ranges are a separate claim: they are kept as dated observations and never become rules.
 *
 *   node dist/tools/importers/hackage-deprecations.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/hackage-deprecations.js --record   read Hackage again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { formatPurl } from "../../src/purl.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveContext, liveFinalUrl } from "./kit/http.js";
import { renderPromotion } from "./promote.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/hackage-deprecations.json";
export const RECORDING_PATH = "tests/importers/recordings/hackage-deprecations/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/hackage-deprecations/baseline.json";
export const OBSERVATIONS_PATH = "tests/importers/recordings/hackage-deprecations/observations.json";
export const COVERAGE_PATH = "metrics/coverage/hackage-deprecations.json";
export const REGISTRY_PATH = "registry/haskell.json";
export const DEPRECATED_URL = "https://hackage.haskell.org/packages/deprecated.json";
export const preferredUrl = (name: string) => `https://hackage.haskell.org/package/${name}/preferred.json`;
const PACKAGE_NAME = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/u;
const REQUEST_CAP = 60;

export interface HackageSelection {
  schemaVersion: "ebb.hackage-deprecations.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  /** The archived copy of the deprecation list that the rules cite. */
  archiveUrl?: string;
  packages: string[];
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

export interface Observation {
  observedAt: string;
  deprecated: boolean;
  successors: string[];
  nonPreferred: string[];
}
export type Observations = Record<string, Observation[]>;

const sha256 = (data: string) => createHash("sha256").update(data).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: HackageSelection) {
  return sha256(JSON.stringify(core));
}

/** Haskell `Data.Version` order: numeric branches compared as lists, so `1.0` is before `1.0.0`. */
export function comparePvp(left: string, right: string): number {
  const branch = (value: string) => {
    if (!/^\d+(?:\.\d+)*$/u.test(value)) throw new ImporterError(`Invalid Haskell version "${value}".`);
    return value.split(".").map(BigInt);
  };
  const a = branch(left);
  const b = branch(right);
  for (let index = 0; index < Math.min(a.length, b.length); index++)
    if (a[index] !== b[index]) return a[index]! < b[index]! ? -1 : 1;
  return Math.sign(a.length - b.length);
}

/** The whole list or nothing: a malformed or truncated response must not replace a prior snapshot. */
export function parseDeprecations(body: string): Map<string, string[]> {
  const list = JSON.parse(body) as unknown;
  if (!Array.isArray(list) || !list.length) throw new ImporterError("Hackage returned no deprecation list.");
  return new Map(
    list.map((entry: { "deprecated-package"?: unknown; "in-favour-of"?: unknown }) => {
      const name = entry?.["deprecated-package"];
      const successors = entry?.["in-favour-of"];
      if (typeof name !== "string" || !Array.isArray(successors) || !successors.every((s) => typeof s === "string"))
        throw new ImporterError("Hackage returned a malformed deprecation entry.");
      return [name, successors as string[]];
    }),
  );
}

/** Version-specific claims of one package, or null when Hackage does not publish it. */
async function preferred(context: ImporterContext, name: string): Promise<string[] | null> {
  if (!PACKAGE_NAME.test(name)) return null;
  let body: string;
  try {
    body = await context.fetchText(preferredUrl(name));
  } catch (error) {
    if (error instanceof ImporterError && /HTTP (?:404|410)\b/u.test(error.message)) return null;
    throw error;
  }
  const document = JSON.parse(body) as { "normal-version"?: unknown; "deprecated-version"?: unknown };
  const list = document["deprecated-version"] ?? [];
  if (!Array.isArray(document["normal-version"] ?? []) || !Array.isArray(list))
    throw new ImporterError(`Unexpected preferred versions for ${name}.`);
  return (list as string[]).slice().sort(comparePvp);
}

/** A successor resolves only to a published, undeprecated, unambiguous other package. */
function unresolvedSuccessor(
  name: string,
  successor: string,
  deprecations: ReadonlyMap<string, string[]>,
  published: boolean,
): string | undefined {
  if (!PACKAGE_NAME.test(successor)) return `"${successor}" is not a package name.`;
  if (successor.toLowerCase() === name.toLowerCase())
    return `"${successor}" differs from the package only in spelling.`;
  if (!published) return `Hackage does not publish "${successor}".`;
  if (deprecations.has(successor)) return `"${successor}" is itself deprecated.`;
  return undefined;
}

function draftRule(name: string, successors: string[], resolved: boolean, accessedAt: string, archiveUrl: string) {
  const purl = formatPurl({ type: "hackage", name });
  const targets = resolved
    ? successors.map((successor) => ({
        purl: formatPurl({ type: "hackage", name: successor }),
        name: successor,
        kind: successors.length === 1 ? ("successor" as const) : ("alternative" as const),
      }))
    : [];
  return {
    id: `haskell.hackage.${name.toLowerCase()}.deprecated`,
    ecosystem: "haskell",
    purl,
    vers: "vers:intdot/*",
    event: "deprecated" as const,
    title: `${name} is deprecated on Hackage`,
    summary: successors.length
      ? `Hackage marks ${name} as deprecated in favour of ${successors.join(", ")}.`
      : `Hackage marks ${name} as deprecated and names no successor.`,
    severity: "medium" as const,
    // Several successors are alternatives, so no single one is promoted as the replacement.
    ...(targets.length === 1 ? { replacement: targets[0]!.purl } : {}),
    ...(targets.length ? { replacements: targets } : {}),
    noDeadline: { reason: "vendor-gives-no-date" as const, source: DEPRECATED_URL, checkedAt: accessedAt },
    ...(successors.length ? {} : { noSuccessor: { reason: "vendor-names-none" as const, source: DEPRECATED_URL } }),
    singleSource: {
      reason: "sole-publisher" as const,
      note: "Only the Hackage package database records package deprecation and its declared successors.",
    },
    sources: [
      {
        title: "Hackage deprecated packages",
        url: DEPRECATED_URL,
        accessedAt,
        archiveUrl,
        archivedAt: archiveUrl.replace(/^.*\/web\/(\d{4})(\d{2})(\d{2}).*$/u, "$1-$2-$3"),
      },
    ],
  };
}

export async function collect(context: ImporterContext, selection: HackageSelection) {
  const today = isoDate(context.now);
  if (!selection.archiveUrl) throw new ImporterError("Missing the archived deprecation list.");
  const deprecations = parseDeprecations(await context.fetchText(DEPRECATED_URL));
  // The rules cite the archive, so the run records it too.
  await context.fetchText(selection.archiveUrl);
  const rules: ReturnType<typeof draftRule>[] = [];
  const observations: Record<string, Observation> = {};
  const unresolved: { key: string; reason: string }[] = [];
  const spellings = new Set<string>();
  for (const name of selection.packages) {
    if (!PACKAGE_NAME.test(name) || spellings.has(name.toLowerCase()))
      throw new ImporterError(`Ambiguous or invalid package name "${name}".`);
    spellings.add(name.toLowerCase());
    const nonPreferred = await preferred(context, name);
    const key = formatPurl({ type: "hackage", name });
    if (nonPreferred === null) {
      unresolved.push({ key, reason: "Hackage does not publish this package." });
      continue;
    }
    const successors = deprecations.get(name);
    observations[key] = {
      observedAt: today,
      deprecated: successors !== undefined,
      successors: successors ?? [],
      nonPreferred,
    };
    if (!successors) continue;
    const problems: string[] = [];
    for (const successor of successors) {
      const published = (await preferred(context, successor)) !== null;
      const problem = unresolvedSuccessor(name, successor, deprecations, published);
      if (problem) problems.push(problem);
    }
    // The evidence stays in the observation; the rule names no target it cannot resolve.
    if (problems.length) unresolved.push({ key, reason: problems.join(" ") });
    rules.push(draftRule(name, successors, !problems.length, today, selection.archiveUrl));
  }
  return { rules, observations, unresolved };
}

/** Claim content only, so a refresh that finds the same facts writes nothing. */
const claim = ({ provenance: _provenance, confidence: _confidence, ...rule }: RegistryV2Rule) =>
  JSON.stringify(rule, (key, value: unknown) =>
    ["accessedAt", "archiveUrl", "archivedAt", "checkedAt"].includes(key) ? undefined : value,
  );

export function applyRules(registry: RegistryV2, result: Awaited<ReturnType<typeof collect>>) {
  for (const rule of registry.rules)
    if (result.observations[rule.purl]?.deprecated === false)
      throw new ImporterError(`Hackage withdrew the deprecation behind ${rule.id}. The prior data is kept.`);
  const byId = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const changed: string[] = [];
  for (const draft of result.rules) {
    const current = byId.get(draft.id);
    const rule: RegistryV2Rule = {
      ...draft,
      provenance: current?.provenance ?? {
        observedAt: draft.sources[0]!.accessedAt,
        reviewedAt: draft.sources[0]!.accessedAt,
        reviewer: "ebb-importer",
        method: "imported",
        importer: "hackage-deprecations",
      },
    };
    if (current && claim(current) === claim(rule)) continue;
    byId.set(rule.id, rule);
    changed.push(rule.id);
  }
  return { registry: { ...registry, rules: [...byId.values()] }, changed };
}

/** Append a dated entry only when a package's claims differ from its latest one. */
export function reconcile(history: Observations, current: Record<string, Observation>): Observations {
  const next = { ...history };
  for (const [key, observation] of Object.entries(current)) {
    const entries = next[key] ?? [];
    const { observedAt: _latest, ...latest } = entries.at(-1) ?? { observedAt: "" };
    const { observedAt: _now, ...now } = observation;
    if (!isDeepStrictEqual(latest, now)) next[key] = [...entries, observation];
  }
  return next;
}

/** What Hackage said about a package on a day, or undefined before the first observation. */
export const observationAsOf = (history: Observations, key: string, day: string) =>
  history[key]?.filter(({ observedAt }) => observedAt <= day).at(-1);

export function coverageReport(
  selection: HackageSelection,
  result: Awaited<ReturnType<typeof collect>>,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const covered = new Set(result.rules.map(({ purl }) => purl));
  const numerator = baseline.eligibleKeys.filter((key) => covered.has(key)).length;
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator,
      denominator: baseline.eligibleKeys.length,
      growth: numerator - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: result.rules.map(({ purl, replacements }) => ({
      key: purl,
      successors: replacements?.map((target) => target.purl) ?? [],
    })),
    unresolved: result.unresolved,
    observationsOnly: Object.entries(result.observations)
      .filter(([, { deprecated }]) => !deprecated)
      .map(([key, { nonPreferred }]) => ({ key, nonPreferred: nonPreferred.length })),
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "recorded Hackage deprecation entries", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
    evidence: selection.archiveUrl,
  });
}

/** Save the list in the Wayback Machine and return the address of the raw capture. */
async function archive(): Promise<string> {
  const saved = await liveFinalUrl(`https://web.archive.org/save/${DEPRECATED_URL}`, 120_000);
  const timestamp = /\/web\/(\d{14})\//u.exec(saved)?.[1];
  if (!timestamp) throw new ImporterError("Could not archive the Hackage deprecation list.");
  return `https://web.archive.org/web/${timestamp}id_/${DEPRECATED_URL}`;
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<HackageSelection>(SELECTION_PATH);
  const text = await readFile(REGISTRY_PATH, "utf8");
  const registry = JSON.parse(text) as RegistryV2;
  const history = await json<Observations>(OBSERVATIONS_PATH);
  if (values.record) {
    const now = new Date();
    const live = await scanCheckpoint(liveContext(), ".cache/hackage-deprecations", isoDate(now), REQUEST_CAP);
    const recorder = recordingContext(live);
    // The first run has no archive to replay, so it makes one before reading.
    const prior = selection.archiveUrl;
    selection.archiveUrl ??= await archive();
    let fresh = await collect(recorder.context, selection);
    const changed = applyRules(registry, fresh).changed.length;
    if (!changed && isDeepStrictEqual(reconcile(history, fresh.observations), history)) {
      console.log("Hackage deprecations are unchanged.");
      return;
    }
    let recording = recorder.recording("hackage-deprecations");
    if (prior && changed) {
      selection.archiveUrl = await archive();
      const again = recordingContext(live);
      fresh = await collect(again.context, selection);
      recording = again.recording("hackage-deprecations");
    }
    await writeRecording(RECORDING_PATH, recording);
    const saved = await readRecording(RECORDING_PATH);
    selection.capturedAt = saved.recordedAt;
    selection.inputs = saved.responses.map(({ url, body }) => ({
      url,
      accessedAt: saved.recordedAt,
      sha256: sha256(body ?? ""),
      pointer: url.endsWith("/preferred.json") ? "/deprecated-version" : "/",
    }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording), selection);
  const second = await collect(replayContext(recording), selection);
  const applied = applyRules(registry, first);
  if (applied.changed.length) await writeFile(REGISTRY_PATH, renderPromotion(text, applied.registry, applied.changed));
  await writeFile(OBSERVATIONS_PATH, `${JSON.stringify(reconcile(history, first.observations), null, 2)}\n`);
  const report = coverageReport(
    selection,
    first,
    await json(BASELINE_PATH),
    isDeepStrictEqual(first, second) && !applyRules(applied.registry, second).changed.length,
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
