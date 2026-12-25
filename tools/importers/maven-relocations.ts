/**
 * Maven relocations of a frozen artifact cohort, read from published POMs into `registry/java.json`.
 * A relocation moves coordinates; it does not say the old release reached end of life.
 *
 *   node dist/tools/importers/maven-relocations.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/maven-relocations.js --record   read Maven Central again first
 */
import { writeRegistry } from "../build/registry-shards.js";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { formatPurl } from "../../src/purl.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { versionScheme } from "../../src/vers/index.js";
import { metric } from "../metrics/header.js";
import { mavenInventory } from "../rule-checks/machine/successor.js";
import { isoDate } from "./canonical.js";
import { metadataUrl, pomUrl, relocationOf } from "./java-2.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveContext, liveFinalUrl } from "./kit/http.js";
import { MAVEN_COORDINATE } from "./maven-candidates.js";
import { renderPromotion } from "./promote.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/maven-relocations.json";
export const RECORDING_PATH = "tests/importers/recordings/maven-relocations/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/maven-relocations/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/maven-relocations.json";
export const REGISTRY_PATH = "registry/java.json";
const REQUEST_CAP = 120;

/** Every published version from `from` to `to` is read; the rule claims no version outside them. */
interface Artifact {
  coordinate: string;
  from: string;
  to: string;
}

export interface RelocationSelection {
  schemaVersion: "ebb.maven-relocations.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  artifacts: Artifact[];
  /** Archived copy of each POM the rules cite. */
  archives: Record<string, string>;
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

const sha256 = (data: string) => createHash("sha256").update(data).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: RelocationSelection) {
  return sha256(JSON.stringify(core));
}

export interface Target {
  group: string;
  artifact: string;
  version: string;
}

/** The static relocation of one POM with Maven's defaults applied, or why it cannot be used. */
export function readRelocation(pom: string, source: Target): { target: Target } | { problem: string } {
  if (/<!(?:DOCTYPE|ENTITY)/iu.test(pom)) return { problem: "The POM declares an external entity." };
  const relocation = relocationOf(pom);
  if (!relocation) return { problem: "The POM declares no relocation." };
  const target = {
    group: relocation.group ?? source.group,
    artifact: relocation.artifact ?? source.artifact,
    version: relocation.version ?? source.version,
  };
  const values = Object.values(target);
  if (values.some((value) => value.includes("${"))) return { problem: "The relocation uses an unresolved property." };
  if (!values.every((value) => MAVEN_COORDINATE.test(value)))
    return { problem: "The relocation has invalid coordinates." };
  return { target };
}

const read = (context: ImporterContext, url: string) =>
  context.fetchText(url, { accept: "application/xml,text/xml;q=0.9,*/*;q=0.5" });

/** A POM Central does not have leaves the record unresolved; any other failure stops the run. */
async function readPom(context: ImporterContext, url: string): Promise<string | undefined> {
  try {
    return await read(context, url);
  } catch (error) {
    if (error instanceof ImporterError && /HTTP 404/u.test(error.message)) return undefined;
    throw error;
  }
}

const compare = (left: string, right: string) => versionScheme("maven").compare(left, right);

async function resolve(context: ImporterContext, { coordinate, from, to }: Artifact) {
  const [group, artifact] = coordinate.split(":") as [string, string];
  const inventory = mavenInventory(await read(context, metadataUrl(group, artifact)), group, artifact);
  const versions = inventory.versions.filter((v) => compare(v, from) >= 0 && compare(v, to) <= 0).sort(compare);
  if (!versions.includes(from) || !versions.includes(to))
    throw new ImporterError(`${coordinate} no longer lists ${from} and ${to}.`);
  const moves: { target: Target; kept: boolean }[] = [];
  for (const version of versions) {
    const pom = await readPom(context, pomUrl(group, artifact, version));
    if (pom === undefined) return { problem: `Maven Central has no POM for ${version}.` };
    const result = readRelocation(pom, { group, artifact, version });
    if ("problem" in result) return result;
    moves.push({ target: result.target, kept: result.target.version === version });
  }
  const { target, kept } = moves[0]!;
  const same = moves.every(
    (move) =>
      move.target.group === target.group &&
      move.target.artifact === target.artifact &&
      move.kept === kept &&
      (kept || move.target.version === target.version),
  );
  if (!same) return { problem: "The POMs in the range name different targets." };
  if (target.group === group && target.artifact === artifact)
    return { problem: "Only the version changes, which names no other package." };

  // A rule needs a target Central publishes: its inventory and the POM the successor gate reads.
  const metadata = await readPom(context, metadataUrl(target.group, target.artifact));
  if (metadata === undefined) return { problem: "Maven Central has no metadata for the target." };
  const published = mavenInventory(metadata, target.group, target.artifact);
  const pinned = kept ? undefined : target.version;
  const check = pinned ?? published.release ?? [...published.versions].sort(compare).at(-1);
  if (!check || !published.versions.includes(check)) return { problem: "Maven Central does not publish the target." };
  if ((await readPom(context, pomUrl(target.group, target.artifact, check))) === undefined)
    return { problem: `Maven Central has no POM for the target ${check}.` };
  return { group, artifact, versions, target, pinned };
}

type Resolved = Exclude<Awaited<ReturnType<typeof resolve>>, { problem: string }>;

/** The newest POM of the range, which the rule cites. POMs of one publisher are one source, not two. */
const cited = ({ group, artifact, versions }: Resolved) => {
  const version = versions.at(-1)!;
  return { version, url: pomUrl(group, artifact, version) };
};

function draftRule(found: Resolved, archives: Record<string, string>, accessedAt: string) {
  const { group, artifact, versions, target, pinned } = found;
  const coordinate = `${group}:${artifact}`;
  const successor = `${target.group}:${target.artifact}`;
  const [low, high] = [versions[0]!, versions.at(-1)!];
  return {
    id: `java.maven.${group}.${artifact}.relocated`,
    ecosystem: "java",
    purl: formatPurl({ type: "maven", namespace: group, name: artifact }),
    vers: `vers:maven/${low === high ? low : `>=${low}|<=${high}`}`,
    event: "deprecated" as const,
    title: `${coordinate} has moved to ${successor}`,
    summary: `The POM of ${coordinate} ${high} declares a relocation to ${successor}${pinned ? ` ${pinned}` : ""}.`,
    severity: "medium" as const,
    replacement: successor,
    replacements: [
      {
        purl: formatPurl({ type: "maven", namespace: target.group, name: target.artifact }),
        ...(pinned ? { vers: `vers:maven/${pinned}` } : {}),
        name: successor,
        kind: "successor" as const,
      },
    ],
    noDeadline: {
      reason: "vendor-gives-no-date" as const,
      source: pomUrl(group, artifact, high),
      checkedAt: accessedAt,
    },
    singleSource: {
      reason: "sole-publisher" as const,
      note: "The artifact's own POM on Maven Central is the only declaration of its relocation.",
    },
    sources: [cited(found)].map(({ version, url }) => {
      const archiveUrl = archives[url];
      if (!archiveUrl) throw new ImporterError(`Missing the archived copy of ${url}.`);
      return {
        title: `${coordinate} ${version} POM on Maven Central`,
        url,
        accessedAt,
        archiveUrl,
        archivedAt: archiveUrl.replace(/^.*\/web\/(\d{4})(\d{2})(\d{2}).*$/u, "$1-$2-$3"),
      };
    }),
  };
}

export async function collect(context: ImporterContext, selection: RelocationSelection) {
  const found: Resolved[] = [];
  const unresolved: { key: string; reason: string }[] = [];
  for (const entry of selection.artifacts) {
    const result = await resolve(context, entry);
    if ("problem" in result) unresolved.push({ key: purlOf(entry.coordinate), reason: result.problem });
    else found.push(result);
  }
  return { found, unresolved, today: isoDate(context.now) };
}

const purlOf = (coordinate: string) => {
  const [namespace, name] = coordinate.split(":") as [string, string];
  return formatPurl({ type: "maven", namespace, name });
};

/** Claim content only, so a refresh that finds the same facts writes nothing. */
const claim = ({ provenance: _provenance, confidence: _confidence, ...rule }: RegistryV2Rule) =>
  JSON.stringify(rule, (key, value: unknown) =>
    ["accessedAt", "archiveUrl", "archivedAt", "checkedAt"].includes(key) ? undefined : value,
  );

export function applyRules(
  registry: RegistryV2,
  result: Awaited<ReturnType<typeof collect>>,
  archives: Record<string, string>,
) {
  const byId = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const changed: string[] = [];
  for (const entry of result.found) {
    const draft = draftRule(entry, archives, result.today);
    const current = byId.get(draft.id);
    const rule: RegistryV2Rule = {
      ...draft,
      provenance: current?.provenance ?? {
        observedAt: result.today,
        reviewedAt: result.today,
        reviewer: "ebb-importer",
        method: "imported",
        importer: "maven-relocations",
      },
    };
    if (current && claim(current) === claim(rule)) continue;
    byId.set(rule.id, rule);
    changed.push(rule.id);
  }
  return { registry: { ...registry, rules: [...byId.values()] }, changed };
}

export function coverageReport(
  selection: RelocationSelection,
  result: Awaited<ReturnType<typeof collect>>,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const covered = new Map(result.found.map((entry) => [purlOf(`${entry.group}:${entry.artifact}`), entry]));
  const numerator = baseline.eligibleKeys.filter((key) => covered.has(key)).length;
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator,
      denominator: baseline.eligibleKeys.length,
      growth: numerator - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: [...covered].map(([key, { target, versions }]) => ({
      key,
      target: purlOf(`${target.group}:${target.artifact}`),
      versions: versions.length,
    })),
    unresolved: result.unresolved,
    evidence: Object.entries(selection.archives).map(([url, archiveUrl]) => ({ url, archiveUrl })),
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "static relocation elements of the recorded POMs", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

/** An existing Wayback capture of the POM, or a new one. Released POMs never change. */
async function archive(url: string): Promise<string> {
  let final = await liveFinalUrl(`https://web.archive.org/web/2026id_/${url}`, 60_000).catch(() => "");
  if (!/\/web\/\d{14}/u.test(final)) final = await liveFinalUrl(`https://web.archive.org/save/${url}`, 120_000);
  const timestamp = /\/web\/(\d{14})/u.exec(final)?.[1];
  if (!timestamp) throw new ImporterError(`Could not archive ${url}.`);
  return `https://web.archive.org/web/${timestamp}id_/${url}`;
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<RelocationSelection>(SELECTION_PATH);
  const text = await readFile(REGISTRY_PATH, "utf8");
  const registry = JSON.parse(text) as RegistryV2;
  if (values.record) {
    const live = await scanCheckpoint(liveContext(), ".cache/maven-relocations", isoDate(new Date()), REQUEST_CAP);
    const recorder = recordingContext(live);
    const fresh = await collect(recorder.context, selection);
    for (const { url } of fresh.found.map(cited)) {
      if (!selection.archives[url]) {
        selection.archives[url] = await archive(url);
        // Archiving is rate limited, so each capture is kept even when a later one fails.
        await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
      }
      // The gates compare the rule with what the archive serves, so the run records it too.
      await recorder.context.fetchText(selection.archives[url]);
    }
    if (!applyRules(registry, fresh, selection.archives).changed.length) {
      console.log("Maven relocations are unchanged.");
      return;
    }
    await writeRecording(RECORDING_PATH, recorder.recording("maven-relocations"));
    const saved = await readRecording(RECORDING_PATH);
    selection.capturedAt = saved.recordedAt;
    selection.inputs = saved.responses
      .filter(({ body }) => body !== undefined)
      .map(({ url, body }) => ({
        url,
        accessedAt: saved.recordedAt,
        sha256: sha256(body!),
        pointer: url.endsWith(".pom") ? "/project/distributionManagement/relocation" : "/metadata/versioning",
      }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording), selection);
  const second = await collect(replayContext(recording), selection);
  const applied = applyRules(registry, first, selection.archives);
  if (applied.changed.length) writeRegistry(REGISTRY_PATH, renderPromotion(text, applied.registry, applied.changed));
  const report = coverageReport(
    selection,
    first,
    await json(BASELINE_PATH),
    isDeepStrictEqual(first, second) && !applyRules(applied.registry, second, selection.archives).changed.length,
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
