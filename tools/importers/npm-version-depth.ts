import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { purlIdentity } from "../../src/purl.js";
import { isIsoDate, type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { compareStrictSemver, isValidStrictSemver } from "../../src/vers/semver.js";
import { metric } from "../metrics/header.js";
import { packageMetadataUrl, purlFor, ruleSlug } from "./npm.js";
import { npmReplacement, replacementMention } from "./npm-replacement.js";
import {
  deprecatedMajorRanges,
  npmMessage,
  npmPackumentRevision,
  readPackument,
  type NpmPackument,
} from "./npm-versions.js";
import { deprecatedTitle, noSuccessor, publisher } from "./registry-text.js";
import { readNpmVersionDepthSelection, type NpmVersionDepthSelection } from "./selection/npm-version-depth.js";
import type { DraftRule, Importer, ImporterContext } from "./types.js";

export const NPM_VERSION_DEPTH_ID = "npm-version-depth";
export const NPM_VERSION_DEPTH_BASELINE_PATH = "tests/importers/recordings/npm-version-depth/baseline.json";
export const NPM_VERSION_DEPTH_RECORDING_PATH = "tests/importers/recordings/npm-version-depth/recording.json";
export const NPM_VERSION_DEPTH_SNAPSHOTS_PATH = "tests/importers/recordings/npm-version-depth/snapshots.json";
export const NPM_VERSION_DEPTH_SOURCES = [
  { title: "npm registry package metadata", url: "https://registry.npmjs.org/" },
  { title: "npm deprecate", url: "https://docs.npmjs.com/cli/v11/commands/npm-deprecate/" },
] as const;

const SHA256 = /^[a-f0-9]{64}$/u;

function pointerToken(value: string): string {
  return value.replaceAll("~", "~0").replaceAll("/", "~1");
}

export interface NpmVersionDepthClaim {
  readonly version: string;
  readonly message?: string;
  readonly pointer: string;
}

export interface NpmVersionDepthSnapshot {
  readonly name: string;
  readonly purl: string;
  readonly url: string;
  readonly capturedAt: string;
  readonly revision: string;
  readonly digest: string;
  readonly versions: readonly NpmVersionDepthClaim[];
}

export function npmVersionDepthKey(purl: string, version: string): string {
  return `${purl}@${version}`;
}

export function snapshotNpmPackument(
  name: string,
  packument: NpmPackument,
  capturedAt = new Date().toISOString().slice(0, 10),
): NpmVersionDepthSnapshot {
  const fallbackDigest = createHash("sha256").update(JSON.stringify(packument)).digest("hex");
  const digest = packument.upstreamSha256 ?? fallbackDigest;
  const revision = npmPackumentRevision(packument) ?? digest;
  const versions = Object.entries(packument.versions ?? {})
    .filter(([version]) => isValidStrictSemver(version))
    .sort(([left], [right]) => compareStrictSemver(left, right))
    .map(([version, manifest]) => {
      const message = npmMessage(manifest);
      return {
        version,
        ...(message === undefined ? {} : { message }),
        pointer: `/versions/${pointerToken(version)}${message === undefined ? "" : "/deprecated"}`,
      };
    });
  return {
    name,
    purl: purlFor(name),
    url: packageMetadataUrl(name),
    capturedAt,
    revision,
    digest,
    versions,
  };
}

export function npmVersionDepthEligibleKeys(snapshots: readonly NpmVersionDepthSnapshot[]): string[] {
  return [
    ...new Set(
      snapshots.flatMap((snapshot) =>
        snapshot.versions
          .filter(({ message }) => message !== undefined)
          .map(({ version }) => npmVersionDepthKey(snapshot.purl, version)),
      ),
    ),
  ].sort();
}

export interface NpmVersionDepthCorrections {
  readonly withdrawn: readonly { version: string; previous: string }[];
  readonly changed: readonly { version: string; previous: string; current: string }[];
  readonly added: readonly { version: string; current: string }[];
  readonly unchanged: readonly string[];
}

const emptyCorrections = (): NpmVersionDepthCorrections => ({
  withdrawn: [],
  changed: [],
  added: [],
  unchanged: [],
});

/** Compare two observations without rewriting either snapshot. */
export function compareNpmVersionSnapshots(
  previous: NpmVersionDepthSnapshot,
  current: NpmVersionDepthSnapshot,
): NpmVersionDepthCorrections {
  const before = new Map(previous.versions.map(({ version, message }) => [version, message]));
  const after = new Map(current.versions.map(({ version, message }) => [version, message]));
  const withdrawn: { version: string; previous: string }[] = [];
  const changed: { version: string; previous: string; current: string }[] = [];
  const added: { version: string; current: string }[] = [];
  const unchanged: string[] = [];
  for (const version of [...new Set([...before.keys(), ...after.keys()])].sort(compareStrictSemver)) {
    const old = before.get(version);
    const now = after.get(version);
    if (old !== undefined && now === undefined) withdrawn.push({ version, previous: old });
    else if (old === undefined && now !== undefined) added.push({ version, current: now });
    else if (old !== undefined && now !== undefined) {
      if (old === now) unchanged.push(version);
      else changed.push({ version, previous: old, current: now });
    }
  }
  return { withdrawn, changed, added, unchanged };
}

export interface ReplayedNpmVersionSnapshot {
  readonly snapshot: NpmVersionDepthSnapshot;
  readonly corrections: NpmVersionDepthCorrections;
}

/** Replay a fixed snapshot sequence, preserving each earlier snapshot and recording later corrections. */
export function replayNpmVersionSnapshots(snapshots: readonly NpmVersionDepthSnapshot[]): ReplayedNpmVersionSnapshot[] {
  return snapshots.map((snapshot, index) => {
    const copy = structuredClone(snapshot);
    const previous = snapshots[index - 1];
    return {
      snapshot: copy,
      corrections: previous ? compareNpmVersionSnapshots(previous, snapshot) : emptyCorrections(),
    };
  });
}

export interface NpmVersionDepthSnapshotsFile {
  readonly schemaVersion: "ebb.npm-version-depth.snapshots.v1";
  readonly package: string;
  readonly snapshots: readonly NpmVersionDepthSnapshot[];
}

export function validateNpmVersionDepthSnapshots(value: unknown): NpmVersionDepthSnapshotsFile {
  const fail = (message: string): never => {
    throw new Error(`Invalid npm version depth snapshots: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<NpmVersionDepthSnapshotsFile>;
  if (input.schemaVersion !== "ebb.npm-version-depth.snapshots.v1") return fail("unexpected schemaVersion");
  if (typeof input.package !== "string" || !input.package.trim()) return fail("package is required");
  if (!Array.isArray(input.snapshots) || input.snapshots.length === 0) return fail("snapshots must be non-empty");
  for (const [index, snapshot] of input.snapshots.entries()) {
    if (!snapshot || typeof snapshot !== "object") return fail(`snapshots[${index}] is not an object`);
    if (typeof snapshot.name !== "string" || typeof snapshot.purl !== "string")
      return fail(`snapshots[${index}] needs name and purl`);
    if (typeof snapshot.url !== "string" || !/^https:\/\//u.test(snapshot.url))
      return fail(`snapshots[${index}].url must be https`);
    if (typeof snapshot.capturedAt !== "string" || !isIsoDate(snapshot.capturedAt))
      return fail(`snapshots[${index}].capturedAt must be YYYY-MM-DD`);
    if (typeof snapshot.revision !== "string" || !snapshot.revision.trim())
      return fail(`snapshots[${index}].revision is required`);
    if (typeof snapshot.digest !== "string" || !SHA256.test(snapshot.digest))
      return fail(`snapshots[${index}].digest must be a SHA-256 hex string`);
    if (!Array.isArray(snapshot.versions)) return fail(`snapshots[${index}].versions must be a list`);
    const versions = new Set<string>();
    for (const [versionIndex, claim] of snapshot.versions.entries()) {
      if (!claim || typeof claim !== "object") return fail(`snapshots[${index}].versions[${versionIndex}] is invalid`);
      if (typeof claim.version !== "string" || !isValidStrictSemver(claim.version))
        return fail(`snapshots[${index}].versions[${versionIndex}].version must be strict semver`);
      if (versions.has(claim.version)) return fail(`snapshots[${index}] repeats ${claim.version}`);
      versions.add(claim.version);
      if (claim.message !== undefined && (typeof claim.message !== "string" || !claim.message.trim()))
        return fail(`snapshots[${index}].versions[${versionIndex}].message must be non-empty when present`);
      if (typeof claim.pointer !== "string" || !claim.pointer.startsWith("/"))
        return fail(`snapshots[${index}].versions[${versionIndex}].pointer must be a JSON pointer`);
    }
  }
  return input as NpmVersionDepthSnapshotsFile;
}

export async function readNpmVersionDepthSnapshots(
  path = NPM_VERSION_DEPTH_SNAPSHOTS_PATH,
): Promise<NpmVersionDepthSnapshotsFile> {
  return validateNpmVersionDepthSnapshots(JSON.parse(await readFile(path, "utf8")) as unknown);
}

export interface NpmVersionDepthBaseline {
  readonly schemaVersion: "ebb.npm-version-depth.baseline.v1";
  readonly capturedAt: string;
  readonly selectionDigest: string;
  readonly inputDigest: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly eligibleKeys: readonly string[];
  readonly coveredKeys: readonly string[];
  readonly coverageDenominator: number;
  readonly coverageNumerator: number;
  readonly ruleIds: readonly string[];
  readonly uniqueFacts: { readonly count: number; readonly keys: readonly string[] };
}

export function validateNpmVersionDepthBaseline(
  value: unknown,
  selection?: NpmVersionDepthSelection,
): NpmVersionDepthBaseline {
  const fail = (message: string): never => {
    throw new Error(`Invalid npm version depth baseline: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<NpmVersionDepthBaseline>;
  if (input.schemaVersion !== "ebb.npm-version-depth.baseline.v1") return fail("unexpected schemaVersion");
  if (typeof input.capturedAt !== "string" || !isIsoDate(input.capturedAt))
    return fail("capturedAt must be YYYY-MM-DD");
  if (typeof input.selectionDigest !== "string" || !SHA256.test(input.selectionDigest))
    return fail("selectionDigest must be a SHA-256 hex string");
  if (typeof input.inputDigest !== "string" || !SHA256.test(input.inputDigest))
    return fail("inputDigest must be a SHA-256 hex string");
  const cursor = input.cursor;
  if (
    !cursor ||
    typeof cursor !== "object" ||
    !Number.isSafeInteger(cursor.offset) ||
    cursor.offset < 0 ||
    !Number.isSafeInteger(cursor.limit) ||
    cursor.limit < 1 ||
    (cursor.next !== null && (!Number.isSafeInteger(cursor.next) || cursor.next <= cursor.offset))
  )
    return fail("cursor needs non-negative offset, positive limit and next offset or null");
  if (!Array.isArray(input.eligibleKeys) || input.eligibleKeys.length === 0)
    return fail("eligibleKeys must be non-empty");
  if (!input.eligibleKeys.every((key) => typeof key === "string" && key.includes("@")))
    return fail("eligibleKeys must be package@version keys");
  if (new Set(input.eligibleKeys).size !== input.eligibleKeys.length) return fail("eligibleKeys must be unique");
  if (!Array.isArray(input.coveredKeys)) return fail("coveredKeys must be a list");
  if (!input.coveredKeys.every((key) => typeof key === "string")) return fail("coveredKeys must be strings");
  const eligible = new Set(input.eligibleKeys);
  if (new Set(input.coveredKeys).size !== input.coveredKeys.length) return fail("coveredKeys must be unique");
  if (input.coveredKeys.some((key) => !eligible.has(key))) return fail("coveredKeys must be eligible keys");
  if (input.coverageDenominator !== input.eligibleKeys.length)
    return fail("coverageDenominator must equal eligibleKeys length");
  if (input.coverageNumerator !== input.coveredKeys.length)
    return fail("coverageNumerator must equal coveredKeys length");
  if (!Array.isArray(input.ruleIds) || !input.ruleIds.every((id) => typeof id === "string" && id.trim()))
    return fail("ruleIds must be a list of rule IDs");
  if (
    !input.uniqueFacts ||
    typeof input.uniqueFacts !== "object" ||
    input.uniqueFacts.count !== input.uniqueFacts.keys?.length ||
    !Array.isArray(input.uniqueFacts.keys)
  )
    return fail("uniqueFacts must list its keys and count");
  if (selection) {
    if (input.selectionDigest !== selection.digest) return fail("selectionDigest does not match the selection");
    if (JSON.stringify(input.cursor) !== JSON.stringify(selection.cursor))
      return fail("cursor does not match the selection");
  }
  return input as NpmVersionDepthBaseline;
}

export async function readNpmVersionDepthBaseline(
  path = NPM_VERSION_DEPTH_BASELINE_PATH,
  selection?: NpmVersionDepthSelection,
): Promise<NpmVersionDepthBaseline> {
  return validateNpmVersionDepthBaseline(JSON.parse(await readFile(path, "utf8")) as unknown, selection);
}

export function npmVersionDepthImporter(selection?: NpmVersionDepthSelection): Importer {
  return {
    id: NPM_VERSION_DEPTH_ID,
    ecosystem: "npm",
    description:
      "Per-version npm deprecation ranges, including patch, partial-major and prerelease gaps with raw source revisions",
    sources: NPM_VERSION_DEPTH_SOURCES,

    async import(context: ImporterContext) {
      const chosen = selection ?? (await readNpmVersionDepthSelection());
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      const observedPurls: string[] = [];
      const capturedAt = context.now.toISOString().slice(0, 10);
      for (const entry of chosen.packages) {
        const packument = await readPackument(context, entry.name);
        if (!packument) {
          notes.push(`Skipped ${entry.name}: not found on npm.`);
          continue;
        }
        const entries = Object.entries(packument.versions ?? {});
        if (entries.length) observedPurls.push(purlFor(entry.name));
        const snapshot = snapshotNpmPackument(entry.name, packument, capturedAt);
        const ranges = deprecatedMajorRanges(packument);
        if (!ranges.length) notes.push(`${entry.name}: no flagged versions were found.`);
        const perMajor = new Map<number, number>();
        for (const range of ranges) {
          const count = perMajor.get(range.firstMajor) ?? 0;
          perMajor.set(range.firstMajor, count + 1);
          const suffix = `.major-${range.firstMajor}${count ? `-${count + 1}` : ""}`;
          const majors =
            range.firstMajor === range.lastMajor ? `${range.firstMajor}` : `${range.firstMajor}–${range.lastMajor}`;
          const replacement = await npmReplacement(context, range.message, entry.name);
          rules.push({
            id: `npm.package.${ruleSlug(entry.name)}${suffix}.deprecated`,
            ecosystem: "npm",
            purl: purlFor(entry.name),
            vers: range.vers,
            event: "deprecated",
            title: deprecatedTitle(entry.name, majors),
            summary: range.message,
            severity: "medium",
            confidence: "likely",
            ...(replacement
              ? { replacements: [replacement], replacement: replacement.name }
              : replacementMention(range.message, entry.name)
                ? {}
                : { noSuccessor: noSuccessor(packageMetadataUrl(entry.name)) }),
            singleSource: publisher("npm"),
            sources: [{ title: `${entry.name} registry metadata`, url: packageMetadataUrl(entry.name) }],
            "x-npm": {
              versions: range.versions,
              message: range.message,
              revision: snapshot.revision,
              sourceDigest: snapshot.digest,
            },
          });
        }
      }
      if (rules.length > 0)
        notes.push(
          "Official flags captured. Archive and review evidence are pending; review these drafts before adding rules.",
        );
      return { rules, notes, observedPurls };
    },
  };
}

export interface NpmVersionDepthCase {
  readonly purl: string;
  readonly version: string;
  readonly rules: readonly string[];
  readonly scope?: "source";
}

export interface NpmVersionDepthCoverageItem {
  readonly key: string;
  readonly purl: string;
  readonly version: string;
  readonly message: string;
  readonly pointer: string;
  readonly state: "verified" | "unresolved";
  readonly rules: string[];
  readonly evidence: { ruleId: string; title: string; url: string; archiveUrl?: string; accessedAt?: string }[];
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

function matchingRules(
  rules: readonly RegistryV2Rule[],
  purl: string,
  version: string,
  scope?: "source",
): RegistryV2Rule[] {
  const identity = purlIdentity(purl);
  return rules.filter(
    (rule) =>
      rule.event === "deprecated" &&
      (rule.usageScope === "source") === (scope === "source") &&
      purlIdentity(rule.purl) === identity &&
      versContains(rule.vers, version),
  );
}

/** Build the checked-in coverage report from the frozen selection, baseline, snapshots and registry. */
export function npmVersionDepthCoverageReport(input: {
  selection: NpmVersionDepthSelection;
  baseline: NpmVersionDepthBaseline;
  snapshots: readonly NpmVersionDepthSnapshot[];
  registry: Pick<RegistryV2, "rules">;
  cases: readonly NpmVersionDepthCase[];
  measuredAt: string;
  corrections?: {
    snapshots: number;
    withdrawn: number;
    changed: number;
    added: number;
    unchanged: number;
  };
  replayIdentical?: boolean;
}) {
  const { selection, baseline, snapshots, registry, cases, measuredAt } = input;
  if (baseline.selectionDigest !== selection.digest)
    throw new Error("The npm version depth baseline does not match the frozen selection.");
  const replayedKeys = npmVersionDepthEligibleKeys(snapshots);
  if (
    replayedKeys.length !== baseline.eligibleKeys.length ||
    replayedKeys.some((key, index) => key !== baseline.eligibleKeys[index])
  )
    throw new Error("Replay produced different eligible keys than the frozen baseline.");
  const claims = new Map<string, { message: string; pointer: string }>();
  for (const snapshot of snapshots)
    for (const claim of snapshot.versions)
      if (claim.message !== undefined)
        claims.set(npmVersionDepthKey(snapshot.purl, claim.version), {
          message: claim.message,
          pointer: claim.pointer,
        });
  const cohortPurls = new Set(selection.packages.map(({ purl }) => purlIdentity(purl)));
  const items: NpmVersionDepthCoverageItem[] = baseline.eligibleKeys.map((key) => {
    const split = key.lastIndexOf("@");
    const purl = key.slice(0, split);
    const version = key.slice(split + 1);
    const claim = claims.get(key);
    if (!claim) throw new Error(`The frozen claim ${key} is missing from the replay snapshots.`);
    const matched = matchingRules(registry.rules, purl, version);
    const evidence = [
      ...new Map(
        matched
          .flatMap((rule) =>
            rule.sources.map((source) => ({
              ruleId: rule.id,
              title: source.title,
              url: source.url,
              ...(source.archiveUrl ? { archiveUrl: source.archiveUrl } : {}),
              ...(source.accessedAt ? { accessedAt: source.accessedAt } : {}),
            })),
          )
          .map((entry) => [`${entry.ruleId}\n${entry.url}`, entry]),
      ).values(),
    ];
    return {
      key,
      purl,
      version,
      message: claim.message,
      pointer: claim.pointer,
      state: matched.length ? "verified" : "unresolved",
      rules: matched.map(({ id }) => id).sort(),
      evidence,
    };
  });
  const covered = items.filter(({ state }) => state === "verified");
  const unresolved = items.filter(({ state }) => state === "unresolved");
  const cohortRules = registry.rules.filter(
    (rule) => rule.event === "deprecated" && cohortPurls.has(purlIdentity(rule.purl)),
  );
  const relevantCases = cases.filter(({ purl }) => cohortPurls.has(purlIdentity(purl)));
  const verifiedCases = relevantCases.filter((item) => {
    const actual = matchingRules(registry.rules, item.purl, item.version, item.scope)
      .map(({ id }) => id)
      .sort();
    const expected = [...item.rules].sort();
    return JSON.stringify(actual) === JSON.stringify(expected);
  });
  const sources = selection.inputs.map(({ url, accessedAt, sha256, upstreamSha256, pointer }) => ({
    url,
    accessedAt,
    ageDays: Math.max(0, dayNumber(measuredAt) - dayNumber(accessedAt)),
    sha256,
    upstreamSha256,
    pointer,
  }));
  const oldest = [...sources].sort((left, right) => left.accessedAt.localeCompare(right.accessedAt))[0]!;
  const maxAgeDays = 30;
  const growth = covered.length - baseline.coverageNumerator;
  const uniqueFacts = {
    count: covered.length,
    baseline: baseline.uniqueFacts.count,
    growth: covered.length - baseline.uniqueFacts.count,
  };
  const corrections = input.corrections;
  return metric({
    measuredAt,
    commit: null,
    selection: {
      path: "tools/importers/selection/npm-version-depth.json",
      query: selection.selectionQuery,
      cursor: selection.cursor,
      capturedAt: selection.capturedAt,
      digest: selection.digest,
    },
    baseline: {
      path: NPM_VERSION_DEPTH_BASELINE_PATH,
      inputDigest: baseline.inputDigest,
      selectionDigest: baseline.selectionDigest,
      denominator: baseline.coverageDenominator,
      numerator: baseline.coverageNumerator,
      unresolved: baseline.coverageDenominator - baseline.coverageNumerator,
      rules: baseline.ruleIds,
    },
    coverage: {
      numerator: covered.length,
      denominator: items.length,
      unknowns: unresolved.length,
      rate: items.length ? covered.length / items.length : 0,
      growth,
      items,
    },
    uniqueVerifiedFacts: uniqueFacts,
    inventoryGrowth: {
      baselineRules: baseline.ruleIds.length,
      rules: cohortRules.map(({ id }) => id).sort(),
      addedRules: cohortRules
        .map(({ id }) => id)
        .filter((id) => !baseline.ruleIds.includes(id))
        .sort(),
      verifiedFacts: growth,
    },
    unresolvedRecords: unresolved.map(({ key, message }) => ({
      key,
      reason: "no promoted rule matches the flagged version",
      message,
    })),
    freshness: {
      measuredAt,
      maxAgeDays,
      oldest: oldest.accessedAt,
      days: Math.max(...sources.map(({ ageDays }) => ageDays)),
      stale: sources.filter(({ ageDays }) => ageDays > maxAgeDays).length,
      sources,
    },
    precision: {
      checkedCases: relevantCases.length,
      verifiedCases: verifiedCases.length,
      ratio: relevantCases.length ? verifiedCases.length / relevantCases.length : 0,
    },
    replay: { identicalOnRepeat: input.replayIdentical ?? true },
    ...(corrections ? { corrections } : {}),
    evidence: [
      ...new Map(
        covered
          .flatMap(({ key, purl, version, pointer, rules, evidence }) =>
            evidence.map((entry) => ({
              key,
              purl,
              version,
              pointer,
              ruleId: entry.ruleId,
              title: entry.title,
              url: entry.url,
              ...(entry.archiveUrl ? { archiveUrl: entry.archiveUrl } : {}),
              ...(entry.accessedAt ? { accessedAt: entry.accessedAt } : {}),
              rules,
            })),
          )
          .map((entry) => [`${entry.key}\n${entry.ruleId}\n${entry.url}`, entry]),
      ).values(),
    ],
  });
}

export function correctionsSummary(snapshots: NpmVersionDepthSnapshotsFile) {
  const replayed = replayNpmVersionSnapshots(snapshots.snapshots);
  return {
    snapshots: snapshots.snapshots.length,
    withdrawn: replayed.reduce((total, entry) => total + entry.corrections.withdrawn.length, 0),
    changed: replayed.reduce((total, entry) => total + entry.corrections.changed.length, 0),
    added: replayed.reduce((total, entry) => total + entry.corrections.added.length, 0),
    unchanged: replayed.reduce((total, entry) => total + entry.corrections.unchanged.length, 0),
  };
}
