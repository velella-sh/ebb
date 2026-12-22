import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { metric } from "../metrics/header.js";
import { purlIdentity } from "../../src/purl.js";
import { isIsoDate, type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { isValidStrictSemver } from "../../src/vers/semver.js";
import { versContains } from "../../src/vers.js";
import {
  cargoIndexEligibleKeys,
  cargoIndexKey,
  cargoYankCorrectionsSummary,
  type CargoIndexSnapshot,
} from "./rust-2.js";
import type { CargoYankedSelection } from "./selection/cargo-yanked.js";

export const CARGO_YANKED_BASELINE_PATH = "tests/importers/recordings/cargo-yanked/baseline.json";
export const CARGO_YANKED_RECORDING_PATH = "tests/importers/recordings/cargo-yanked/recording.json";
export const CARGO_YANKED_SNAPSHOTS_PATH = "tests/importers/recordings/cargo-yanked/snapshots.json";

const SHA256 = /^[a-f0-9]{64}$/u;

export interface CargoYankedSnapshotsFile {
  readonly schemaVersion: "ebb.cargo-yanked.snapshots.v1";
  readonly crate: string;
  readonly snapshots: readonly CargoIndexSnapshot[];
}

export function validateCargoYankedSnapshots(value: unknown): CargoYankedSnapshotsFile {
  const fail = (message: string): never => {
    throw new Error(`Invalid Cargo yanked snapshots: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<CargoYankedSnapshotsFile>;
  if (input.schemaVersion !== "ebb.cargo-yanked.snapshots.v1") return fail("unexpected schemaVersion");
  if (typeof input.crate !== "string" || !input.crate.trim()) return fail("crate is required");
  if (!Array.isArray(input.snapshots) || input.snapshots.length === 0) return fail("snapshots must be non-empty");
  for (const [index, snapshot] of input.snapshots.entries()) {
    if (!snapshot || typeof snapshot !== "object") return fail(`snapshots[${index}] is not an object`);
    if (snapshot.name !== input.crate) return fail(`snapshots[${index}].name must be ${input.crate}`);
    if (typeof snapshot.purl !== "string" || snapshot.purl !== `pkg:cargo/${input.crate}`)
      return fail(`snapshots[${index}].purl must be pkg:cargo/${input.crate}`);
    if (typeof snapshot.url !== "string" || !snapshot.url.startsWith("https://index.crates.io/"))
      return fail(`snapshots[${index}].url must be the sparse index`);
    if (typeof snapshot.capturedAt !== "string" || !isIsoDate(snapshot.capturedAt))
      return fail(`snapshots[${index}].capturedAt must be YYYY-MM-DD`);
    if (typeof snapshot.digest !== "string" || !SHA256.test(snapshot.digest))
      return fail(`snapshots[${index}].digest must be a SHA-256 hex string`);
    if (typeof snapshot.inventoryComplete !== "boolean")
      return fail(`snapshots[${index}].inventoryComplete must be a boolean`);
    if (!Array.isArray(snapshot.incomplete)) return fail(`snapshots[${index}].incomplete must be a list`);
    if (!Array.isArray(snapshot.records)) return fail(`snapshots[${index}].records must be a list`);
    const versions = new Set<string>();
    for (const [recordIndex, record] of snapshot.records.entries()) {
      if (!record || typeof record !== "object")
        return fail(`snapshots[${index}].records[${recordIndex}] is not an object`);
      if (record.name !== input.crate)
        return fail(`snapshots[${index}].records[${recordIndex}].name must be ${input.crate}`);
      if (typeof record.version !== "string" || !record.version.trim())
        return fail(`snapshots[${index}].records[${recordIndex}].version is required`);
      if (!isValidStrictSemver(record.version))
        return fail(`snapshots[${index}].records[${recordIndex}].version must be SemVer`);
      if (typeof record.cksum !== "string" || !SHA256.test(record.cksum))
        return fail(`snapshots[${index}].records[${recordIndex}].cksum must be a SHA-256 hex string`);
      if (typeof record.yanked !== "boolean")
        return fail(`snapshots[${index}].records[${recordIndex}].yanked must be a boolean`);
      if (typeof record.pointer !== "string" || !/^\/lines\/\d+\/yanked$/u.test(record.pointer))
        return fail(`snapshots[${index}].records[${recordIndex}].pointer must be /lines/<index>/yanked`);
      if (versions.has(record.version)) return fail(`snapshots[${index}] repeats ${record.version}`);
      versions.add(record.version);
    }
  }
  return input as CargoYankedSnapshotsFile;
}

export async function readCargoYankedSnapshots(path = CARGO_YANKED_SNAPSHOTS_PATH): Promise<CargoYankedSnapshotsFile> {
  return validateCargoYankedSnapshots(JSON.parse(await readFile(path, "utf8")) as unknown);
}

export interface CargoYankedBaseline {
  readonly schemaVersion: "ebb.cargo-yanked.baseline.v1";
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

export function cargoYankedInputDigest(selection: CargoYankedSelection): string {
  return createHash("sha256")
    .update(
      selection.inputs
        .map(({ url, accessedAt, sha256, pointer }) => `${url}\n${accessedAt}\n${sha256}\n${pointer}`)
        .sort()
        .join("\n"),
    )
    .digest("hex");
}

export function validateCargoYankedBaseline(value: unknown, selection?: CargoYankedSelection): CargoYankedBaseline {
  const fail = (message: string): never => {
    throw new Error(`Invalid Cargo yanked baseline: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<CargoYankedBaseline>;
  if (input.schemaVersion !== "ebb.cargo-yanked.baseline.v1") return fail("unexpected schemaVersion");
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
    return fail("eligibleKeys must be crate@version keys");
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
    if (input.inputDigest !== cargoYankedInputDigest(selection))
      return fail("inputDigest does not match the selection inputs");
    if (JSON.stringify(input.cursor) !== JSON.stringify(selection.cursor))
      return fail("cursor does not match the selection");
  }
  return input as CargoYankedBaseline;
}

export async function readCargoYankedBaseline(
  path = CARGO_YANKED_BASELINE_PATH,
  selection?: CargoYankedSelection,
): Promise<CargoYankedBaseline> {
  return validateCargoYankedBaseline(JSON.parse(await readFile(path, "utf8")) as unknown, selection);
}

export interface CargoYankedCase {
  readonly purl: string;
  readonly version: string;
  readonly rules: readonly string[];
  readonly scope?: "source";
}

export interface CargoYankedCoverageItem {
  readonly key: string;
  readonly purl: string;
  readonly version: string;
  readonly state: "verified" | "unresolved";
  readonly observationState: "yanked" | "live" | "incomplete";
  readonly cksum: string;
  readonly pointer: string;
  readonly rules: string[];
  readonly evidence: { ruleId: string; title: string; url: string; archiveUrl?: string; accessedAt?: string }[];
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

function matchingRules(rules: readonly RegistryV2Rule[], purl: string, version: string): RegistryV2Rule[] {
  const identity = purlIdentity(purl);
  return rules.filter(
    (rule) => rule.event === "removed" && purlIdentity(rule.purl) === identity && versContains(rule.vers, version),
  );
}

/** Build the checked-in coverage report from the frozen selection, baseline, snapshots and registry. */
export function cargoYankedCoverageReport(input: {
  selection: CargoYankedSelection;
  baseline: CargoYankedBaseline;
  snapshots: readonly CargoIndexSnapshot[];
  registry: Pick<RegistryV2, "rules">;
  cases: readonly CargoYankedCase[];
  measuredAt: string;
  corrections?: ReturnType<typeof cargoYankCorrectionsSummary>;
  replayIdentical?: boolean;
}) {
  const { selection, baseline, snapshots, registry, cases, measuredAt } = input;
  if (baseline.selectionDigest !== selection.digest)
    throw new Error("The Cargo yanked baseline does not match the frozen selection.");
  if (baseline.inputDigest !== cargoYankedInputDigest(selection))
    throw new Error("The Cargo yanked baseline does not match the selection inputs.");
  const replayedKeys = cargoIndexEligibleKeys(snapshots);
  if (
    replayedKeys.length !== baseline.eligibleKeys.length ||
    replayedKeys.some((key, index) => key !== baseline.eligibleKeys[index])
  )
    throw new Error("Replay produced different eligible keys than the frozen baseline.");
  const records = new Map<
    string,
    { purl: string; version: string; yanked: boolean; complete: boolean; cksum: string; pointer: string }
  >();
  for (const snapshot of snapshots)
    for (const record of snapshot.records)
      records.set(cargoIndexKey(snapshot.purl, record.version), {
        purl: snapshot.purl,
        version: record.version,
        yanked: record.yanked,
        complete: snapshot.inventoryComplete,
        cksum: record.cksum,
        pointer: record.pointer,
      });
  const cohortPurls = new Set(selection.crates.map(({ purl }) => purlIdentity(purl)));
  const items: CargoYankedCoverageItem[] = baseline.eligibleKeys.map((key) => {
    const split = key.lastIndexOf("@");
    const purl = key.slice(0, split);
    const version = key.slice(split + 1);
    const record = records.get(key);
    if (!record) throw new Error(`The frozen version ${key} is missing from the replay snapshots.`);
    const matched = matchingRules(registry.rules, purl, version);
    const verified = record.complete && record.yanked && matched.length > 0;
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
      state: verified ? "verified" : "unresolved",
      observationState: !record.complete ? "incomplete" : record.yanked ? "yanked" : "live",
      cksum: record.cksum,
      pointer: record.pointer,
      rules: matched.map(({ id }) => id).sort(),
      evidence,
    };
  });
  const covered = items.filter(({ state }) => state === "verified");
  const unresolved = items.filter(({ state }) => state === "unresolved");
  const cohortRules = registry.rules.filter(
    (rule) => rule.event === "removed" && cohortPurls.has(purlIdentity(rule.purl)),
  );
  const cohortRuleIds = new Set(cohortRules.map(({ id }) => id));
  const relevantCases = cases.filter(
    ({ purl, rules }) =>
      cohortPurls.has(purlIdentity(purl)) && (rules.some((id) => cohortRuleIds.has(id)) || rules.length === 0),
  );
  const verifiedCases = relevantCases.filter((item) => {
    const actual = matchingRules(registry.rules, item.purl, item.version)
      .map(({ id }) => id)
      .sort();
    const expected = item.rules.filter((id) => cohortRuleIds.has(id)).sort();
    return JSON.stringify(actual) === JSON.stringify(expected);
  });
  const sources = selection.inputs.map(({ url, accessedAt, sha256, pointer }) => ({
    url,
    accessedAt,
    ageDays: Math.max(0, dayNumber(measuredAt) - dayNumber(accessedAt)),
    sha256,
    pointer,
  }));
  const oldest = [...sources].sort((left, right) => left.accessedAt.localeCompare(right.accessedAt))[0]!;
  const maxAgeDays = 90;
  const growth = covered.length - baseline.coverageNumerator;
  const uniqueFacts = {
    count: covered.length,
    baseline: baseline.uniqueFacts.count,
    growth: covered.length - baseline.uniqueFacts.count,
  };
  const resolveReason = (item: CargoYankedCoverageItem): string => {
    if (item.observationState === "incomplete") return "incomplete index response";
    if (item.observationState === "live") return "restored on unyank; no current rule applies";
    return "no promoted rule matches the yanked version";
  };
  return metric({
    measuredAt,
    commit: null,
    selection: {
      path: "tools/importers/selection/cargo-yanked.json",
      query: selection.selectionQuery,
      cursor: selection.cursor,
      capturedAt: selection.capturedAt,
      digest: selection.digest,
    },
    baseline: {
      path: CARGO_YANKED_BASELINE_PATH,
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
    unresolvedRecords: unresolved.map((item) => ({
      key: item.key,
      state: item.observationState,
      reason: resolveReason(item),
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
    ...(input.corrections ? { corrections: input.corrections } : {}),
    evidence: [
      ...new Map(
        covered
          .flatMap(({ key, purl, version, cksum, pointer, rules, evidence }) =>
            evidence.map((entry) => ({
              key,
              purl,
              version,
              cksum,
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
