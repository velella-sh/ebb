import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { purlIdentity } from "../../src/purl.js";
import { isIsoDate, type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { versionScheme, versContains } from "../../src/vers.js";
import { metric } from "../metrics/header.js";
import {
  isPypiYanked,
  parsePypiSimpleDocument,
  pypiArtifactVersion,
  pypiYankMarker,
  type PypiYankMarker,
} from "./pypi-http.js";
import { normalizeProject, SIMPLE_JSON, simpleUrl } from "./pypi.js";
import { readPypiYankedSelection, type PypiYankedSelection } from "./selection/pypi-yanked.js";
import type { DraftRule, Importer, ImporterContext } from "./types.js";

export const PYPI_YANKED_ID = "pypi-yanked";
export const PYPI_YANKED_BASELINE_PATH = "tests/importers/recordings/pypi-yanked/baseline.json";
export const PYPI_YANKED_RECORDING_PATH = "tests/importers/recordings/pypi-yanked/recording.json";
export const PYPI_YANKED_SNAPSHOTS_PATH = "tests/importers/recordings/pypi-yanked/snapshots.json";
export const PYPI_YANKED_SPEC_URL = "https://packaging.python.org/en/latest/specifications/file-yanking/";
export const PYPI_YANKED_SOURCES = [
  { title: "PyPI Simple API file list", url: "https://pypi.org/simple/" },
  { title: "PyPI file yanking (PEP 592)", url: PYPI_YANKED_SPEC_URL },
] as const;

const SHA256 = /^[a-f0-9]{64}$/u;

export interface PypiYankedArtifact {
  readonly filename: string;
  readonly version: string;
  readonly sha256: string;
  readonly pointer: string;
  readonly yank: PypiYankMarker;
}

export interface PypiYankedSnapshot {
  readonly name: string;
  readonly purl: string;
  readonly url: string;
  readonly capturedAt: string;
  readonly digest: string;
  readonly inventoryComplete: boolean;
  readonly incomplete: readonly string[];
  readonly files: readonly PypiYankedArtifact[];
}

export type PypiYankedState = "complete" | "mixed" | "absent" | "incomplete";

export interface PypiYankedRelease {
  readonly key: string;
  readonly purl: string;
  readonly version: string;
  readonly state: PypiYankedState;
  readonly artifacts: readonly PypiYankedArtifact[];
  readonly reasons: readonly string[];
  readonly yankedArtifacts: number;
  readonly liveArtifacts: number;
}

export function pypiYankedKey(purl: string, version: string): string {
  return `${purl}@${version}`;
}

export function pypiArtifactKey(artifact: Pick<PypiYankedArtifact, "version" | "filename" | "sha256">): string {
  return `${artifact.version}\n${artifact.filename}\n${artifact.sha256}`;
}

export function snapshotPypiYankedProject(
  name: string,
  body: string,
  capturedAt = new Date().toISOString().slice(0, 10),
): PypiYankedSnapshot {
  const document = parsePypiSimpleDocument(body);
  const normalized = normalizeProject(name);
  if (document.name !== undefined) {
    if (typeof document.name !== "string" || normalizeProject(document.name) !== normalized) {
      throw new Error(`Unexpected PyPI project name at ${simpleUrl(name)}.`);
    }
  }
  const incomplete: string[] = [];
  const files: PypiYankedArtifact[] = [];
  if (!Array.isArray(document.files) || document.files.length === 0) {
    incomplete.push("file inventory is missing or empty");
  } else {
    for (const [index, entry] of document.files.entries()) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        incomplete.push(`files[${index}] is not an object`);
        continue;
      }
      const file = entry as Record<string, unknown>;
      if (typeof file.filename !== "string" || !file.filename.trim()) {
        incomplete.push(`files[${index}].filename is missing`);
        continue;
      }
      const rawDigest = (file.hashes as { sha256?: unknown } | undefined)?.sha256;
      if (typeof rawDigest !== "string" || !SHA256.test(rawDigest.toLowerCase())) {
        incomplete.push(`files[${index}].hashes.sha256 is missing or malformed`);
        continue;
      }
      const version = pypiArtifactVersion(file.filename, name);
      if (!version) {
        incomplete.push(`files[${index}].filename does not identify a PEP 440 version`);
        continue;
      }
      const yank = pypiYankMarker(file);
      if (yank.kind === "invalid") {
        incomplete.push(`files[${index}].yanked is not a boolean or string`);
        continue;
      }
      files.push({
        filename: file.filename,
        version,
        sha256: rawDigest.toLowerCase(),
        pointer: `/files/${index}/yanked`,
        yank,
      });
    }
  }
  const digest = createHash("sha256").update(body).digest("hex");
  return {
    name: normalized,
    purl: `pkg:pypi/${normalized}`,
    url: simpleUrl(name),
    capturedAt,
    digest,
    inventoryComplete: incomplete.length === 0,
    incomplete,
    files: files.sort(
      (left, right) =>
        versionScheme("pypi").compare(left.version, right.version) || left.filename.localeCompare(right.filename),
    ),
  };
}

export function aggregatePypiYankedSnapshot(snapshot: PypiYankedSnapshot): PypiYankedRelease[] {
  const byVersion = new Map<string, PypiYankedArtifact[]>();
  for (const file of snapshot.files) {
    const list = byVersion.get(file.version);
    if (list) list.push(file);
    else byVersion.set(file.version, [file]);
  }
  return [...byVersion.entries()]
    .sort(([left], [right]) => versionScheme("pypi").compare(left, right))
    .map(([version, artifacts]) => {
      const yankedArtifacts = artifacts.filter(({ yank }) => isPypiYanked(yank)).length;
      const liveArtifacts = artifacts.length - yankedArtifacts;
      const state: PypiYankedState = !snapshot.inventoryComplete
        ? "incomplete"
        : yankedArtifacts === 0
          ? "absent"
          : liveArtifacts === 0
            ? "complete"
            : "mixed";
      const reasons = [
        ...new Set(
          artifacts.flatMap(({ yank }) => (yank.kind === "reason" && yank.reason.trim() ? [yank.reason] : [])),
        ),
      ];
      return {
        key: pypiYankedKey(snapshot.purl, version),
        purl: snapshot.purl,
        version,
        state,
        artifacts: artifacts.sort((left, right) => left.filename.localeCompare(right.filename)),
        reasons,
        yankedArtifacts,
        liveArtifacts,
      };
    });
}

export function pypiYankedEligibleKeys(snapshots: readonly PypiYankedSnapshot[]): string[] {
  return [
    ...new Set(
      snapshots.flatMap((snapshot) =>
        aggregatePypiYankedSnapshot(snapshot)
          .filter((release) => release.state !== "absent")
          .map(({ key }) => key),
      ),
    ),
  ].sort();
}

function markerText(marker: PypiYankMarker): string {
  switch (marker.kind) {
    case "reason":
      return marker.reason;
    case "empty":
      return "";
    case "true":
      return "true";
    case "false":
      return "false";
    case "missing":
      return "missing";
    case "invalid":
      return "invalid";
  }
}

export interface PypiYankedCorrections {
  readonly withdrawn: readonly { version: string; filename: string; sha256: string; current: string }[];
  readonly reinstated: readonly { version: string; filename: string; sha256: string; previous: string }[];
  readonly changed: readonly {
    version: string;
    filename: string;
    sha256: string;
    previous: string;
    current: string;
  }[];
  readonly unchanged: readonly string[];
}

const emptyCorrections = (): PypiYankedCorrections => ({
  withdrawn: [],
  reinstated: [],
  changed: [],
  unchanged: [],
});

/** Compare two observations without rewriting either snapshot. */
export function comparePypiYankedSnapshots(
  previous: PypiYankedSnapshot,
  current: PypiYankedSnapshot,
): PypiYankedCorrections {
  const before = new Map(previous.files.map((file) => [pypiArtifactKey(file), file]));
  const after = new Map(current.files.map((file) => [pypiArtifactKey(file), file]));
  const withdrawn: { version: string; filename: string; sha256: string; current: string }[] = [];
  const reinstated: { version: string; filename: string; sha256: string; previous: string }[] = [];
  const changed: {
    version: string;
    filename: string;
    sha256: string;
    previous: string;
    current: string;
  }[] = [];
  const unchanged: string[] = [];
  const keys = [...new Set([...before.keys(), ...after.keys()])].sort();
  for (const key of keys) {
    const old = before.get(key);
    const now = after.get(key);
    if (old !== undefined && !now) continue;
    const oldYanked = old !== undefined && isPypiYanked(old.yank);
    const newYanked = now !== undefined && isPypiYanked(now.yank);
    const artifact = now ?? old!;
    const meta = { version: artifact.version, filename: artifact.filename, sha256: artifact.sha256 };
    if (oldYanked && !newYanked) {
      reinstated.push({ ...meta, previous: markerText(old!.yank) });
    } else if (!oldYanked && newYanked) {
      withdrawn.push({ ...meta, current: markerText(now!.yank) });
    } else if (oldYanked && newYanked) {
      if (markerText(old!.yank) === markerText(now!.yank) && old!.yank.kind === now!.yank.kind) unchanged.push(key);
      else changed.push({ ...meta, previous: markerText(old!.yank), current: markerText(now!.yank) });
    } else {
      unchanged.push(key);
    }
  }
  return { withdrawn, reinstated, changed, unchanged };
}

export interface ReplayedPypiYankedSnapshot {
  readonly snapshot: PypiYankedSnapshot;
  readonly corrections: PypiYankedCorrections;
}

/** Replay a fixed snapshot sequence, preserving each earlier snapshot and recording later corrections. */
export function replayPypiYankedSnapshots(snapshots: readonly PypiYankedSnapshot[]): ReplayedPypiYankedSnapshot[] {
  return snapshots.map((snapshot, index) => {
    const copy = structuredClone(snapshot);
    const previous = snapshots[index - 1];
    return {
      snapshot: copy,
      corrections: previous ? comparePypiYankedSnapshots(previous, snapshot) : emptyCorrections(),
    };
  });
}

export interface PypiYankedSnapshotsFile {
  readonly schemaVersion: "ebb.pypi-yanked.snapshots.v1";
  readonly project: string;
  readonly snapshots: readonly PypiYankedSnapshot[];
}

function validateMarker(value: unknown, where: string): PypiYankMarker {
  const fail = (message: string): never => {
    throw new Error(`Invalid PyPI yanked snapshots: ${where}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("marker must be an object");
  const marker = value as { kind?: unknown; reason?: unknown };
  if (marker.kind === "missing" || marker.kind === "false" || marker.kind === "true") {
    return { kind: marker.kind };
  }
  if (marker.kind === "empty") {
    if (marker.reason !== "") return fail("empty marker reason must be an empty string");
    return { kind: "empty", reason: "" };
  }
  if (marker.kind === "reason") {
    if (typeof marker.reason !== "string" || !marker.reason) return fail("reason marker needs a non-empty reason");
    return { kind: "reason", reason: marker.reason };
  }
  return fail("unknown marker kind");
}

export function validatePypiYankedSnapshots(value: unknown): PypiYankedSnapshotsFile {
  const fail = (message: string): never => {
    throw new Error(`Invalid PyPI yanked snapshots: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<PypiYankedSnapshotsFile>;
  if (input.schemaVersion !== "ebb.pypi-yanked.snapshots.v1") return fail("unexpected schemaVersion");
  if (typeof input.project !== "string" || !input.project.trim()) return fail("project is required");
  if (!Array.isArray(input.snapshots) || input.snapshots.length === 0) return fail("snapshots must be non-empty");
  for (const [index, snapshot] of input.snapshots.entries()) {
    if (!snapshot || typeof snapshot !== "object") return fail(`snapshots[${index}] is not an object`);
    if (typeof snapshot.name !== "string" || typeof snapshot.purl !== "string")
      return fail(`snapshots[${index}] needs name and purl`);
    if (typeof snapshot.url !== "string" || !/^https:\/\//u.test(snapshot.url))
      return fail(`snapshots[${index}].url must be https`);
    if (typeof snapshot.capturedAt !== "string" || !isIsoDate(snapshot.capturedAt))
      return fail(`snapshots[${index}].capturedAt must be YYYY-MM-DD`);
    if (typeof snapshot.digest !== "string" || !SHA256.test(snapshot.digest))
      return fail(`snapshots[${index}].digest must be a SHA-256 hex string`);
    if (typeof snapshot.inventoryComplete !== "boolean")
      return fail(`snapshots[${index}].inventoryComplete must be a boolean`);
    if (!Array.isArray(snapshot.incomplete)) return fail(`snapshots[${index}].incomplete must be a list`);
    if (!Array.isArray(snapshot.files)) return fail(`snapshots[${index}].files must be a list`);
    const keys = new Set<string>();
    for (const [fileIndex, file] of snapshot.files.entries()) {
      if (!file || typeof file !== "object") return fail(`snapshots[${index}].files[${fileIndex}] is not an object`);
      if (typeof file.filename !== "string" || !file.filename.trim())
        return fail(`snapshots[${index}].files[${fileIndex}].filename is required`);
      if (typeof file.version !== "string" || !file.version.trim())
        return fail(`snapshots[${index}].files[${fileIndex}].version is required`);
      try {
        versionScheme("pypi").compare(file.version, file.version);
      } catch {
        return fail(`snapshots[${index}].files[${fileIndex}].version must be PEP 440`);
      }
      if (typeof file.sha256 !== "string" || !SHA256.test(file.sha256))
        return fail(`snapshots[${index}].files[${fileIndex}].sha256 must be a SHA-256 hex string`);
      if (typeof file.pointer !== "string" || !/^\/files\/\d+\/yanked$/u.test(file.pointer))
        return fail(`snapshots[${index}].files[${fileIndex}].pointer must be /files/<index>/yanked`);
      const marker = validateMarker(file.yank, `snapshots[${index}].files[${fileIndex}].yank`);
      const key = pypiArtifactKey(file);
      if (keys.has(key)) return fail(`snapshots[${index}] repeats artifact ${file.filename}`);
      keys.add(key);
      void marker;
    }
  }
  return input as PypiYankedSnapshotsFile;
}

export async function readPypiYankedSnapshots(path = PYPI_YANKED_SNAPSHOTS_PATH): Promise<PypiYankedSnapshotsFile> {
  return validatePypiYankedSnapshots(JSON.parse(await readFile(path, "utf8")) as unknown);
}

export interface PypiYankedBaseline {
  readonly schemaVersion: "ebb.pypi-yanked.baseline.v1";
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

export function pypiYankedInputDigest(selection: PypiYankedSelection): string {
  return createHash("sha256")
    .update(
      selection.inputs
        .map(({ url, accessedAt, sha256, pointer }) => `${url}\n${accessedAt}\n${sha256}\n${pointer}`)
        .sort()
        .join("\n"),
    )
    .digest("hex");
}

export function validatePypiYankedBaseline(value: unknown, selection?: PypiYankedSelection): PypiYankedBaseline {
  const fail = (message: string): never => {
    throw new Error(`Invalid PyPI yanked baseline: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<PypiYankedBaseline>;
  if (input.schemaVersion !== "ebb.pypi-yanked.baseline.v1") return fail("unexpected schemaVersion");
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
    if (input.inputDigest !== pypiYankedInputDigest(selection))
      return fail("inputDigest does not match the selection inputs");
    if (JSON.stringify(input.cursor) !== JSON.stringify(selection.cursor))
      return fail("cursor does not match the selection");
  }
  return input as PypiYankedBaseline;
}

export async function readPypiYankedBaseline(
  path = PYPI_YANKED_BASELINE_PATH,
  selection?: PypiYankedSelection,
): Promise<PypiYankedBaseline> {
  return validatePypiYankedBaseline(JSON.parse(await readFile(path, "utf8")) as unknown, selection);
}

async function readProject(context: ImporterContext, name: string): Promise<PypiYankedSnapshot | undefined> {
  const url = simpleUrl(name);
  try {
    const body = await context.fetchText(url, { accept: SIMPLE_JSON });
    return snapshotPypiYankedProject(name, body, context.now.toISOString().slice(0, 10));
  } catch (error) {
    if (/HTTP 404\b/u.test((error as Error).message)) return undefined;
    throw error;
  }
}

function ruleVersionSlug(version: string): string {
  return (
    version
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "") || "unknown"
  );
}

export function pypiYankedSummary(name: string, version: string, release: PypiYankedRelease): string {
  const reasons = release.reasons;
  const hasEmpty = release.artifacts.some(({ yank }) => yank.kind === "empty");
  const hasNoReason = release.artifacts.some(({ yank }) => yank.kind === "true");
  const quoted = reasons.map((reason) => `"${reason}"`).join("; ");
  if (reasons.length && (hasEmpty || hasNoReason)) {
    return `PyPI marks all files for ${name} ${version} as yanked. Reasons given: ${quoted}. Some files carry no reason.`;
  }
  if (reasons.length) return `PyPI marks all files for ${name} ${version} as yanked. Reasons given: ${quoted}.`;
  if (hasEmpty) return `PyPI marks all files for ${name} ${version} as yanked with an empty reason.`;
  return `PyPI marks all files for ${name} ${version} as yanked without giving a reason.`;
}

function draftRule(snapshot: PypiYankedSnapshot, release: PypiYankedRelease, suffix: string): DraftRule {
  const slug = normalizeProject(snapshot.name);
  return {
    id: `python.package.${slug}.yanked-${ruleVersionSlug(release.version)}${suffix}`,
    ecosystem: "python",
    purl: snapshot.purl,
    vers: `vers:pypi/${release.version}`,
    event: "removed",
    title: `${slug} ${release.version} is yanked on PyPI`,
    summary: pypiYankedSummary(slug, release.version, release),
    severity: "high",
    confidence: "likely",
    sources: [
      { title: `${slug} PyPI Simple API file list`, url: snapshot.url },
      { title: "PyPI file yanking (PEP 592)", url: PYPI_YANKED_SPEC_URL },
    ],
    noDeadline: { reason: "vendor-gives-no-date", source: snapshot.url, checkedAt: snapshot.capturedAt },
    singleSource: { reason: "sole-publisher", note: "PyPI publishes the yanked file flags for this release." },
    noSuccessor: { reason: "vendor-names-none", source: snapshot.url },
  };
}

export function pypiYankedImporter(selection?: PypiYankedSelection): Importer {
  return {
    id: PYPI_YANKED_ID,
    ecosystem: "python",
    description: "PyPI releases whose complete file inventories are yanked, preserving file reasons and reinstatements",
    sources: PYPI_YANKED_SOURCES,

    async import(context: ImporterContext) {
      const chosen = selection ?? (await readPypiYankedSelection());
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      const observedPurls: string[] = [];
      const usedIds = new Map<string, number>();
      for (const entry of chosen.packages) {
        const snapshot = await readProject(context, entry.name);
        if (!snapshot) {
          notes.push(`Skipped ${entry.name}: not found on PyPI.`);
          continue;
        }
        if (snapshot.files.length > 0) observedPurls.push(snapshot.purl);
        const releases = aggregatePypiYankedSnapshot(snapshot);
        if (!snapshot.inventoryComplete) {
          notes.push(`${entry.name}: incomplete file inventory (${snapshot.incomplete.join("; ")}); no rules drafted.`);
          continue;
        }
        for (const release of releases) {
          if (release.state === "complete") {
            const baseId = `python.package.${normalizeProject(entry.name)}.yanked-${ruleVersionSlug(release.version)}`;
            const count = usedIds.get(baseId) ?? 0;
            usedIds.set(baseId, count + 1);
            rules.push(draftRule(snapshot, release, count ? `-${count + 1}` : ""));
          } else if (release.state === "mixed") {
            notes.push(
              `${entry.name} ${release.version}: partial withdrawal (${release.yankedArtifacts} yanked, ${release.liveArtifacts} live); no rule drafted.`,
            );
          } else if (release.state === "incomplete") {
            notes.push(`${entry.name} ${release.version}: inventory incomplete; no rule drafted.`);
          }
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

export interface PypiYankedCase {
  readonly purl: string;
  readonly version: string;
  readonly rules: readonly string[];
  readonly scope?: "source";
}

export interface PypiYankedCoverageItem {
  readonly key: string;
  readonly purl: string;
  readonly version: string;
  readonly state: "verified" | "unresolved";
  readonly observationState: PypiYankedState;
  readonly artifacts: readonly {
    readonly filename: string;
    readonly sha256: string;
    readonly pointer: string;
    readonly yank: PypiYankMarker;
  }[];
  readonly reasons: readonly string[];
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

export function pypiYankedCorrectionsSummary(file: PypiYankedSnapshotsFile) {
  const replayed = replayPypiYankedSnapshots(file.snapshots);
  return {
    snapshots: file.snapshots.length,
    withdrawn: replayed.reduce((total, entry) => total + entry.corrections.withdrawn.length, 0),
    reinstated: replayed.reduce((total, entry) => total + entry.corrections.reinstated.length, 0),
    changed: replayed.reduce((total, entry) => total + entry.corrections.changed.length, 0),
    unchanged: replayed.reduce((total, entry) => total + entry.corrections.unchanged.length, 0),
  };
}

/** Build the checked-in coverage report from the frozen selection, baseline, snapshots and registry. */
export function pypiYankedCoverageReport(input: {
  selection: PypiYankedSelection;
  baseline: PypiYankedBaseline;
  snapshots: readonly PypiYankedSnapshot[];
  registry: Pick<RegistryV2, "rules">;
  cases: readonly PypiYankedCase[];
  measuredAt: string;
  corrections?: {
    snapshots: number;
    withdrawn: number;
    reinstated: number;
    changed: number;
    unchanged: number;
  };
  replayIdentical?: boolean;
}) {
  const { selection, baseline, snapshots, registry, cases, measuredAt } = input;
  if (baseline.selectionDigest !== selection.digest)
    throw new Error("The PyPI yanked baseline does not match the frozen selection.");
  if (baseline.inputDigest !== pypiYankedInputDigest(selection))
    throw new Error("The PyPI yanked baseline does not match the selection inputs.");
  const replayedKeys = pypiYankedEligibleKeys(snapshots);
  if (
    replayedKeys.length !== baseline.eligibleKeys.length ||
    replayedKeys.some((key, index) => key !== baseline.eligibleKeys[index])
  )
    throw new Error("Replay produced different eligible keys than the frozen baseline.");
  const releases = new Map<string, PypiYankedRelease>();
  for (const snapshot of snapshots)
    for (const release of aggregatePypiYankedSnapshot(snapshot)) releases.set(release.key, release);
  const cohortPurls = new Set(selection.packages.map(({ purl }) => purlIdentity(purl)));
  const items: PypiYankedCoverageItem[] = baseline.eligibleKeys.map((key) => {
    const split = key.lastIndexOf("@");
    const purl = key.slice(0, split);
    const version = key.slice(split + 1);
    const release = releases.get(key);
    if (!release) throw new Error(`The frozen release ${key} is missing from the replay snapshots.`);
    const matched = matchingRules(registry.rules, purl, version);
    const verified = release.state === "complete" && matched.length > 0;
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
      observationState: release.state,
      artifacts: release.artifacts.map(({ filename, sha256, pointer, yank }) => ({
        filename,
        sha256,
        pointer,
        yank,
      })),
      reasons: release.reasons,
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
  const maxAgeDays = 30;
  const growth = covered.length - baseline.coverageNumerator;
  const uniqueFacts = {
    count: covered.length,
    baseline: baseline.uniqueFacts.count,
    growth: covered.length - baseline.uniqueFacts.count,
  };
  const resolveReason = (item: PypiYankedCoverageItem): string => {
    if (item.observationState === "mixed") return "partial withdrawal: live files remain";
    if (item.observationState === "incomplete") return "incomplete file inventory";
    return "no promoted rule matches the yanked release";
  };
  return metric({
    measuredAt,
    commit: null,
    selection: {
      path: "tools/importers/selection/pypi-yanked.json",
      query: selection.selectionQuery,
      cursor: selection.cursor,
      capturedAt: selection.capturedAt,
      digest: selection.digest,
    },
    baseline: {
      path: PYPI_YANKED_BASELINE_PATH,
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
      reasons: item.reasons,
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
          .flatMap(({ key, purl, version, artifacts, rules, evidence }) =>
            evidence.map((entry) => ({
              key,
              purl,
              version,
              files: artifacts.map(({ filename, sha256, pointer }) => ({ filename, sha256, pointer })),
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
