import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { purlIdentity } from "../../src/purl.js";
import { isIsoDate, type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { formatVers, parseVers, validateVersVersions, versContains, versionScheme } from "../../src/vers.js";
import type { VersConstraint } from "../../src/vers.js";
import { metric } from "../metrics/header.js";
import { nugetCatalogPackages } from "./nuget-catalog.js";
import {
  alternateVers,
  deprecationOf,
  normalizeNugetVersion,
  NUGET_PACKAGE_ID,
  pageItems,
  registrationUrl,
  type Deprecation,
  type NuGetReason,
  type RegistrationPage,
} from "./nuget-deprecation.js";
import type { NugetVersionHistorySelection } from "./selection/nuget-version-history.js";
import { fetchJson } from "./types.js";
import type { DraftRule, Importer, ImporterContext } from "./types.js";

export const NUGET_VERSION_HISTORY_ID = "nuget-version-history";
export const NUGET_VERSION_HISTORY_RECORDING_PATH = "tests/importers/recordings/nuget-version-history/recording.json";
export const NUGET_VERSION_HISTORY_BASELINE_PATH = "tests/importers/recordings/nuget-version-history/baseline.json";
export const NUGET_VERSION_HISTORY_SNAPSHOTS_PATH = "tests/importers/recordings/nuget-version-history/snapshots.json";
export const NUGET_VERSION_HISTORY_SOURCES = [
  {
    title: "NuGet registration API",
    url: "https://learn.microsoft.com/en-us/nuget/api/registration-base-url-resource",
  },
];

const compare = versionScheme("nuget").compare;
const SHA256 = /^[a-f0-9]{64}$/u;
const MAX_PAGES = 128;

export interface NugetVersionRecord {
  readonly id: string;
  readonly purl: string;
  readonly version: string;
  readonly key: string;
  readonly listed: boolean;
  readonly reasons: NuGetReason[];
  readonly message?: string;
  readonly alternatePackage?: { id: string; range?: string };
  readonly source: string;
}

export interface NugetRegistrationSnapshot {
  readonly id: string;
  readonly purl: string;
  readonly pages: string[];
  readonly complete: boolean;
  readonly entries: NugetVersionRecord[];
  readonly digest: string;
}

function recordKey(id: string, version: string): string {
  return `pkg:nuget/${id.toLowerCase()}@${normalizeNugetVersion(version)}`;
}

function recordValue(entry: Omit<NugetVersionRecord, "source">) {
  return {
    version: entry.version,
    key: entry.key,
    listed: entry.listed,
    reasons: entry.reasons,
    ...(entry.message === undefined ? {} : { message: entry.message }),
    ...(entry.alternatePackage === undefined ? {} : { alternatePackage: entry.alternatePackage }),
  };
}

function snapshotDigest(pages: readonly string[], entries: readonly NugetVersionRecord[]): string {
  return createHash("sha256")
    .update(JSON.stringify({ pages, entries: entries.map((entry) => recordValue(entry)) }))
    .digest("hex");
}

/** Read every inline and linked registration page, keeping listed state separate from deprecation metadata. */
export async function snapshotNugetRegistration(
  context: ImporterContext,
  id: string,
): Promise<NugetRegistrationSnapshot> {
  const root = registrationUrl(id);
  const index = await fetchJson<{ items?: RegistrationPage[] }>(context, root, { redirect: "error" });
  if (!Array.isArray(index.items)) throw new Error(`Missing NuGet registration pages: ${root}`);
  const pages: string[] = [];
  const entries: NugetVersionRecord[] = [];
  for (const page of index.items) {
    const { items, source } = await pageItems(context, page, root, { redirect: "error" });
    pages.push(source);
    for (const { catalogEntry } of items) {
      if (
        !catalogEntry ||
        typeof catalogEntry.version !== "string" ||
        (catalogEntry.listed !== undefined && typeof catalogEntry.listed !== "boolean")
      ) {
        throw new Error(`Invalid NuGet registration entry: ${root}`);
      }
      const deprecation = deprecationOf(catalogEntry.deprecation);
      const version = catalogEntry.version;
      entries.push({
        id,
        purl: `pkg:nuget/${id}`,
        version,
        key: recordKey(id, version),
        listed: catalogEntry.listed !== false,
        reasons: deprecation?.reasons ?? [],
        ...(deprecation?.message === undefined ? {} : { message: deprecation.message }),
        ...(deprecation?.alternatePackage === undefined ? {} : { alternatePackage: deprecation.alternatePackage }),
        source,
      });
    }
  }
  entries.sort((left, right) => compare(left.version, right.version));
  for (const [index, entry] of entries.entries()) {
    const prior = entries[index - 1];
    if (prior && compare(prior.version, entry.version) === 0)
      throw new Error(`Duplicate NuGet version: ${id} ${entry.version}`);
  }
  return {
    id,
    purl: `pkg:nuget/${id}`,
    pages,
    complete: true,
    entries,
    digest: snapshotDigest(pages, entries),
  };
}

export interface NugetRevisionChange {
  readonly key: string;
  readonly version: string;
  readonly before: Pick<NugetVersionRecord, "listed" | "reasons" | "message" | "alternatePackage">;
  readonly after: Pick<NugetVersionRecord, "listed" | "reasons" | "message" | "alternatePackage">;
}

export interface NugetSnapshotRevision {
  /** The current snapshot was complete, so its withdrawals can be trusted. */
  readonly complete: boolean;
  /** A partial or missing response kept the prior snapshot instead. */
  readonly preserved: boolean;
  readonly added: string[];
  readonly changed: NugetRevisionChange[];
  /** Keys whose deprecation or alternate disappeared, or whose version disappeared entirely. */
  readonly withdrawn: string[];
  readonly unchanged: string[];
}

function withoutSource({ source: _source, ...entry }: NugetVersionRecord) {
  return entry;
}

/** Compare two complete snapshots. A partial current snapshot never withdraws a prior record. */
export function reconcileNugetSnapshots(
  previous: NugetRegistrationSnapshot,
  current: NugetRegistrationSnapshot,
): NugetSnapshotRevision {
  if (!current.complete) {
    return {
      complete: false,
      preserved: true,
      added: [],
      changed: [],
      withdrawn: [],
      unchanged: previous.entries.map(({ key }) => key),
    };
  }
  const before = new Map(previous.entries.map((entry) => [entry.key, entry]));
  const after = new Map(current.entries.map((entry) => [entry.key, entry]));
  const added: string[] = [];
  const changed: NugetRevisionChange[] = [];
  const withdrawn: string[] = [];
  const unchanged: string[] = [];
  for (const [key, entry] of after) {
    const prior = before.get(key);
    if (!prior) {
      added.push(key);
      continue;
    }
    const previousValue = JSON.stringify(recordValue({ ...withoutSource(prior), purl: prior.purl, id: prior.id }));
    const currentValue = JSON.stringify(recordValue({ ...withoutSource(entry), purl: entry.purl, id: entry.id }));
    const hadDeprecation = prior.reasons.length > 0;
    const hasDeprecation = entry.reasons.length > 0;
    if (previousValue === currentValue) {
      unchanged.push(key);
    } else if (hadDeprecation && !hasDeprecation) {
      withdrawn.push(key);
    } else {
      changed.push({
        key,
        version: entry.version,
        before: {
          listed: prior.listed,
          reasons: prior.reasons,
          ...(prior.message === undefined ? {} : { message: prior.message }),
          ...(prior.alternatePackage === undefined ? {} : { alternatePackage: prior.alternatePackage }),
        },
        after: {
          listed: entry.listed,
          reasons: entry.reasons,
          ...(entry.message === undefined ? {} : { message: entry.message }),
          ...(entry.alternatePackage === undefined ? {} : { alternatePackage: entry.alternatePackage }),
        },
      });
    }
  }
  for (const key of before.keys()) if (!after.has(key)) withdrawn.push(key);
  return {
    complete: true,
    preserved: false,
    added: added.sort(),
    changed: changed.sort((left, right) => left.key.localeCompare(right.key)),
    withdrawn: withdrawn.sort(),
    unchanged: unchanged.sort(),
  };
}

export interface NugetHistoryRange extends Deprecation {
  versions: string[];
  vers: string;
}

function metadataKey(info: Deprecation): string {
  const alternate = info.alternatePackage;
  return JSON.stringify([
    info.reasons,
    info.message?.replace(/\s+/gu, " "),
    alternate?.id.toLowerCase(),
    alternate?.range,
  ]);
}

/**
 * Group consecutive stable listed versions with identical reasons, message and alternate. An unlisted version is
 * never deprecated and always separates runs, so it cannot be swallowed by a neighbor's range.
 */
export function versionHistoryRanges(entries: readonly NugetVersionRecord[]): NugetHistoryRange[] {
  const majors = new Map<number, { stable: number; deprecated: number }>();
  const majorOf = (version: string) => Number(/^v?(\d+)/iu.exec(version)?.[1]);
  for (const entry of entries) {
    if (!entry.listed || entry.version.split("+", 1)[0]?.includes("-")) continue;
    const major = majorOf(entry.version);
    const counts = majors.get(major) ?? { stable: 0, deprecated: 0 };
    counts.stable++;
    if (entry.reasons.length) counts.deprecated++;
    majors.set(major, counts);
  }
  const ranges: NugetHistoryRange[] = [];
  let previous: NugetHistoryRange | undefined;
  let previousMajor: number | undefined;
  for (const entry of entries) {
    if (!entry.listed || !entry.reasons.length) {
      previous = undefined;
      previousMajor = undefined;
      continue;
    }
    const info: Deprecation = {
      reasons: entry.reasons,
      ...(entry.message === undefined ? {} : { message: entry.message }),
      ...(entry.alternatePackage === undefined ? {} : { alternatePackage: entry.alternatePackage }),
    };
    const criticalOnly = info.reasons.length === 1 && info.reasons[0] === "CriticalBugs";
    const major = majorOf(entry.version);
    const counts = majors.get(major);
    const qualifies = !criticalOnly || (counts && counts.stable > 1 && counts.stable === counts.deprecated);
    if (!qualifies) {
      previous = undefined;
      continue;
    }
    const stable = !entry.version.split("+", 1)[0]?.includes("-");
    const group =
      previous && metadataKey(previous) === metadataKey(info) && (!criticalOnly || major === previousMajor)
        ? previous
        : undefined;
    if (!stable) {
      previous = group;
      continue;
    }
    if (!group) {
      previous = { ...info, versions: [entry.version], vers: "" };
      ranges.push(previous);
    } else {
      group.versions.push(entry.version);
    }
    previousMajor = major;
  }
  const completeRanges = ranges.filter((range) => {
    if (range.reasons.length !== 1 || range.reasons[0] !== "CriticalBugs") return true;
    return range.versions.length === majors.get(majorOf(range.versions[0]!))?.stable;
  });
  for (const range of completeRanges) {
    const first = range.versions[0]!;
    const last = range.versions.at(-1)!;
    range.vers = versOf(
      compare(first, last) === 0
        ? [{ comparator: "=", version: first }]
        : [
            { comparator: ">=", version: first },
            { comparator: "<=", version: last },
          ],
    );
  }
  return completeRanges;
}

function versOf(constraints: VersConstraint[]): string {
  const range = formatVers({ scheme: "nuget", all: constraints.length === 0, constraints });
  validateVersVersions(range);
  return range;
}

export interface NugetVersionHistoryState {
  cursor: string;
  packages: string[];
  snapshots: {
    id: string;
    pages: string[];
    entries: {
      version: string;
      key: string;
      listed: boolean;
      reasons: NuGetReason[];
      message?: string;
      alternatePackage?: { id: string; range?: string };
      source?: string;
    }[];
  }[];
}

function catalogTimestamp(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z$/u.test(value) || !Number.isFinite(Date.parse(value)))
    throw new Error(`Invalid NuGet cursor: ${value}`);
  return value;
}

export function validateNugetVersionHistoryState(value: unknown): NugetVersionHistoryState {
  const fail = (message: string): never => {
    throw new Error(`Invalid NuGet version history state: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<NugetVersionHistoryState>;
  if (typeof input.cursor !== "string") return fail("cursor is required");
  catalogTimestamp(input.cursor);
  if (!Array.isArray(input.packages)) return fail("packages must be a list");
  const names = new Set<string>();
  for (const id of input.packages) {
    if (typeof id !== "string" || !NUGET_PACKAGE_ID.test(id)) return fail(`invalid package ID: ${String(id)}`);
    if (names.has(id.toLowerCase())) return fail(`repeated package ID: ${id}`);
    names.add(id.toLowerCase());
  }
  if (!Array.isArray(input.snapshots)) return fail("snapshots must be a list");
  const snapshotIds = new Set<string>();
  for (const snapshot of input.snapshots) {
    if (!snapshot || typeof snapshot !== "object" || typeof snapshot.id !== "string")
      return fail("snapshots need an ID");
    if (snapshotIds.has(snapshot.id.toLowerCase())) return fail(`repeated snapshot for ${snapshot.id}`);
    snapshotIds.add(snapshot.id.toLowerCase());
    if (
      !Array.isArray(snapshot.pages) ||
      !snapshot.pages.every((url) => typeof url === "string" && url.startsWith("https://"))
    )
      return fail(`snapshot ${snapshot.id} needs page URLs`);
    if (!Array.isArray(snapshot.entries)) return fail(`snapshot ${snapshot.id} needs entries`);
    let priorVersion: string | undefined;
    const keys = new Set<string>();
    for (const entry of snapshot.entries) {
      if (typeof entry.version !== "string" || entry.key !== recordKey(snapshot.id, entry.version))
        return fail(`snapshot ${snapshot.id} has a mismatched version key`);
      if (keys.has(entry.key)) return fail(`snapshot ${snapshot.id} repeats ${entry.version}`);
      keys.add(entry.key);
      if (priorVersion !== undefined && compare(priorVersion, entry.version) >= 0)
        return fail(`snapshot ${snapshot.id} entries must be sorted by NuGet version`);
      priorVersion = entry.version;
      if (
        typeof entry.listed !== "boolean" ||
        !Array.isArray(entry.reasons) ||
        entry.reasons.some((reason) => !REASONS.has(reason))
      )
        return fail(`snapshot ${snapshot.id} has an invalid record`);
      if (entry.message !== undefined && typeof entry.message !== "string")
        return fail(`snapshot ${snapshot.id} has an invalid message`);
      if (
        entry.alternatePackage !== undefined &&
        (typeof entry.alternatePackage.id !== "string" ||
          !NUGET_PACKAGE_ID.test(entry.alternatePackage.id) ||
          (entry.alternatePackage.range !== undefined && typeof entry.alternatePackage.range !== "string"))
      )
        return fail(`snapshot ${snapshot.id} has an invalid alternate package`);
    }
  }
  return input as NugetVersionHistoryState;
}

export function readNugetVersionHistoryStateText(text: string): NugetVersionHistoryState {
  return validateNugetVersionHistoryState(JSON.parse(text) as unknown);
}

function snapshotFromState(state: NugetVersionHistoryState["snapshots"][number]): NugetRegistrationSnapshot {
  const entries: NugetVersionRecord[] = state.entries.map((entry) => ({
    id: state.id,
    purl: `pkg:nuget/${state.id}`,
    version: entry.version,
    key: entry.key,
    listed: entry.listed,
    reasons: entry.reasons,
    ...(entry.message === undefined ? {} : { message: entry.message }),
    ...(entry.alternatePackage === undefined ? {} : { alternatePackage: entry.alternatePackage }),
    source: entry.source ?? state.pages[0] ?? registrationUrl(state.id),
  }));
  return {
    id: state.id,
    purl: `pkg:nuget/${state.id}`,
    pages: [...state.pages],
    complete: true,
    entries,
    digest: snapshotDigest(state.pages, entries),
  };
}

function stateFromSnapshot(snapshot: NugetRegistrationSnapshot): NugetVersionHistoryState["snapshots"][number] {
  return {
    id: snapshot.id,
    pages: [...snapshot.pages],
    entries: snapshot.entries.map((entry) => ({
      version: entry.version,
      key: entry.key,
      listed: entry.listed,
      reasons: entry.reasons,
      ...(entry.message === undefined ? {} : { message: entry.message }),
      ...(entry.alternatePackage === undefined ? {} : { alternatePackage: entry.alternatePackage }),
      source: entry.source,
    })),
  };
}

/** Share of a snapshot's pages that a resumed traversal could read before a missing page stopped it. */
export interface NugetRegistrationRead {
  snapshot: NugetRegistrationSnapshot;
  complete: boolean;
  error?: string;
}

export async function readRegistration(context: ImporterContext, id: string): Promise<NugetRegistrationRead> {
  try {
    return { snapshot: await snapshotNugetRegistration(context, id), complete: true };
  } catch (error) {
    const message = (error as Error).message;
    if (/HTTP (?:404|410)\b/u.test(message)) {
      return { snapshot: { ...emptySnapshot(id), complete: false }, complete: false, error: message };
    }
    throw error;
  }
}

function emptySnapshot(id: string): NugetRegistrationSnapshot {
  return {
    id,
    purl: `pkg:nuget/${id}`,
    pages: [],
    complete: true,
    entries: [],
    digest: snapshotDigest([], []),
  };
}

function idSlug(id: string): string {
  const name = id.toLowerCase();
  if (/^[a-z0-9]+$/u.test(name)) return name;
  const slug = name.replace(/[^a-z0-9]+/gu, "-").replace(/-$/u, "");
  const key = createHash("sha256").update(name).digest("hex").slice(0, 12);
  return `${slug}.${key}`;
}

function versionSlug(version: string): string {
  return (
    version
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "") || "unknown"
  );
}

function nugetSummary(id: string, count: number, reasons: readonly string[], message?: string): string {
  const base = `NuGet marks ${count} listed stable version${count === 1 ? "" : "s"} of ${id} as deprecated (reason${reasons.length === 1 ? "" : "s"}: ${reasons.join(", ")}).`;
  if (!message) return base;
  const quoted = message.replace(/\s+/gu, " ").trim();
  return `${base} The publisher's message: "${quoted}"`;
}

function draftRulesFor(snapshot: NugetRegistrationSnapshot, notes: string[]): DraftRule[] {
  const ranges = versionHistoryRanges(snapshot.entries);
  const rules: DraftRule[] = [];
  const used = new Map<string, number>();
  for (const range of ranges) {
    const alternate = range.alternatePackage;
    const successorVers = alternate?.range === undefined ? undefined : alternateVers(alternate.range);
    const samePackage = alternate?.id.toLowerCase() === snapshot.id.toLowerCase();
    const successor =
      alternate &&
      NUGET_PACKAGE_ID.test(alternate.id) &&
      (alternate.range === undefined || successorVers !== undefined) &&
      (!samePackage || (successorVers && range.versions.every((version) => !versContains(successorVers, version))))
        ? alternate.id
        : undefined;
    if (alternate && !successor)
      notes.push(`${snapshot.id} ${range.vers}: the stated alternate package or version range requires review.`);
    const baseId = `dotnet.package.${idSlug(snapshot.id)}.deprecated-${versionSlug(range.versions[0]!)}`;
    const count = used.get(baseId) ?? 0;
    used.set(baseId, count + 1);
    const suffix = count ? `-${createHash("sha256").update(metadataKey(range)).digest("hex").slice(0, 6)}` : "";
    rules.push({
      id: `${baseId}${suffix}`,
      ecosystem: "dotnet",
      purl: snapshot.purl,
      vers: range.vers,
      event: "deprecated",
      title: `${snapshot.id} is deprecated on NuGet`,
      summary: nugetSummary(snapshot.id, range.versions.length, range.reasons, range.message),
      severity: "medium",
      confidence: "likely",
      confidenceNote:
        "NuGet's publisher registration verifies the affected versions. Confidence reflects automated source review.",
      ...(successor
        ? {
            replacement: successor,
            replacements: [
              {
                purl: `pkg:nuget/${successor}`,
                name: successor,
                kind: samePackage ? "upgrade" : "successor",
                ...(successorVers ? { vers: successorVers } : {}),
              },
            ],
          }
        : {}),
      singleSource: {
        reason: "sole-publisher",
        note: "NuGet publishes the registration and deprecation metadata for this package.",
      },
      sources: [
        {
          title: `${snapshot.id} on NuGet (deprecation metadata)`,
          url: `https://www.nuget.org/packages/${snapshot.id}`,
        },
        { title: `${snapshot.id} NuGet registration`, url: registrationUrl(snapshot.id) },
        ...[
          ...new Set(
            range.versions.map((version) => snapshot.entries.find((entry) => entry.version === version)!.source),
          ),
        ]
          .filter((url) => url !== registrationUrl(snapshot.id))
          .map((url) => ({ title: `${snapshot.id} NuGet registration page`, url })),
      ],
    });
  }
  return rules;
}

export interface NugetVersionHistoryOptions {
  /** Frozen cohort used offline (tests, coverage). Without it the importer reads the workflow selection. */
  selection?: { packages: readonly { id: string; purl: string }[] };
  /** Incremental catalog state from the last run. */
  state?: NugetVersionHistoryState;
  /** Receives the next state only after every package in the batch was traversed. */
  selected?: (state: NugetVersionHistoryState) => void;
  limit?: number;
}

export function nugetVersionHistoryImporter(options: NugetVersionHistoryOptions = {}): Importer {
  return {
    id: NUGET_VERSION_HISTORY_ID,
    ecosystem: "dotnet",
    description:
      "Version-specific NuGet deprecations and alternate ranges, preserving listed state and revisions across registration pages",
    sources: NUGET_VERSION_HISTORY_SOURCES,

    async import(context) {
      const notes: string[] = [];
      const prior = new Map(
        (options.state?.snapshots ?? []).map((snapshot) => [snapshot.id.toLowerCase(), snapshotFromState(snapshot)]),
      );
      const snapshots = new Map(prior);
      let ids: string[];
      let cursor: string | undefined;
      if (options.state) {
        const discovered = await nugetCatalogPackages(context, options.state.cursor, options.limit ?? MAX_PAGES);
        cursor = discovered.cursor;
        // The catalog reports every change, so only changed packages are traversed. Prior snapshots stay
        // available for reconciliation and drafting instead of being downloaded again.
        ids = [...discovered.ids].sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()));
        notes.push(
          `Catalog through ${cursor}: ${discovered.pageCount} pages, ${discovered.ids.length} changed packages.`,
        );
      } else {
        ids = [...(options.selection?.packages ?? [])]
          .map(({ id }) => id)
          .sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()));
      }
      const observed = new Set<string>();
      for (const id of ids) {
        const read = await readRegistration(context, id);
        const previous = prior.get(id.toLowerCase());
        let snapshot = read.snapshot;
        if (!read.complete) {
          if (!previous) {
            notes.push(`Skipped ${id}: ${read.error ?? "registration could not be read"}.`);
            continue;
          }
          notes.push(`${id}: ${read.error ?? "registration could not be read"}; kept the prior snapshot.`);
          snapshot = previous;
        } else if (previous) {
          const revision = reconcileNugetSnapshots(previous, snapshot);
          if (!revision.complete) {
            snapshot = previous;
          } else {
            if (revision.withdrawn.length)
              notes.push(`${id}: ${revision.withdrawn.length} withdrawn version record(s) detected.`);
            if (revision.changed.length) notes.push(`${id}: ${revision.changed.length} changed version record(s).`);
          }
        }
        snapshots.set(id.toLowerCase(), snapshot);
        if (snapshot.entries.length) observed.add(snapshot.purl);
      }
      // Keep only packages with an outstanding claim. A later catalog change refetches a dropped package.
      for (const [key, snapshot] of snapshots)
        if (!snapshot.entries.some((entry) => entry.reasons.length)) snapshots.delete(key);
      for (const snapshot of snapshots.values()) observed.add(snapshot.purl);
      const rules: DraftRule[] = [];
      for (const snapshot of [...snapshots.values()].sort((left, right) => left.id.localeCompare(right.id))) {
        const unlisted = snapshot.entries.filter((entry) => !entry.listed && entry.reasons.length).length;
        if (unlisted)
          notes.push(`${snapshot.id}: ${unlisted} unlisted version record(s) kept separate from deprecated ranges.`);
        rules.push(...draftRulesFor(snapshot, notes));
      }
      if (options.state && options.selected) {
        options.selected({
          cursor: cursor!,
          packages: [...snapshots.values()].map(({ id }) => id).sort((left, right) => left.localeCompare(right)),
          snapshots: [...snapshots.values()]
            .sort((left, right) => left.id.localeCompare(right.id))
            .map(stateFromSnapshot),
        });
      }
      if (rules.length)
        notes.push(
          "Official registration metadata captured. Archive and review evidence are pending; review these drafts before adding rules.",
        );
      return { rules, notes, observedPurls: [...observed].sort() };
    },
  };
}

export async function readNugetVersionHistoryState(path: string): Promise<NugetVersionHistoryState> {
  return readNugetVersionHistoryStateText(await readFile(path, "utf8"));
}

export interface NugetVersionHistoryBaseline {
  readonly schemaVersion: "ebb.nuget-version-history.baseline.v1";
  readonly capturedAt: string;
  readonly selectionDigest: string;
  readonly inputDigest: string;
  readonly cursor: { readonly at: string; readonly limit: number };
  readonly eligibleKeys: readonly string[];
  readonly coveredKeys: readonly string[];
  readonly coverageDenominator: number;
  readonly coverageNumerator: number;
  readonly ruleIds: readonly string[];
  readonly uniqueFacts: { readonly count: number; readonly keys: readonly string[] };
}

export function nugetVersionHistoryInputDigest(selection: NugetVersionHistorySelection): string {
  return createHash("sha256")
    .update(
      selection.inputs
        .map(({ url, accessedAt, sha256, pointer }) => `${url}\n${accessedAt}\n${sha256}\n${pointer}`)
        .sort()
        .join("\n"),
    )
    .digest("hex");
}

/** Keys of every observed version that carries a deprecation notice. Unlisted records stay eligible. */
export function nugetVersionHistoryEligibleKeys(snapshots: readonly NugetRegistrationSnapshot[]): string[] {
  return [
    ...new Set(
      snapshots.flatMap(({ entries }) => entries.filter((entry) => entry.reasons.length).map((entry) => entry.key)),
    ),
  ].sort();
}

export function validateNugetVersionHistoryBaseline(
  value: unknown,
  selection?: NugetVersionHistorySelection,
): NugetVersionHistoryBaseline {
  const fail = (message: string): never => {
    throw new Error(`Invalid NuGet version history baseline: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<NugetVersionHistoryBaseline>;
  if (input.schemaVersion !== "ebb.nuget-version-history.baseline.v1") return fail("unexpected schemaVersion");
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
    typeof cursor.at !== "string" ||
    !Number.isFinite(Date.parse(cursor.at)) ||
    !Number.isSafeInteger(cursor.limit) ||
    cursor.limit < 1
  )
    return fail("cursor needs a NuGet catalog timestamp and a positive limit");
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
    if (input.inputDigest !== nugetVersionHistoryInputDigest(selection))
      return fail("inputDigest does not match the selection inputs");
    if (JSON.stringify(input.cursor) !== JSON.stringify(selection.cursor))
      return fail("cursor does not match the selection");
  }
  return input as NugetVersionHistoryBaseline;
}

export async function readNugetVersionHistoryBaseline(
  path = NUGET_VERSION_HISTORY_BASELINE_PATH,
  selection?: NugetVersionHistorySelection,
): Promise<NugetVersionHistoryBaseline> {
  return validateNugetVersionHistoryBaseline(JSON.parse(await readFile(path, "utf8")) as unknown, selection);
}

export interface NugetHistorySnapshotEntry {
  readonly version: string;
  readonly listed: boolean;
  readonly reasons: readonly NuGetReason[];
  readonly message?: string;
  readonly alternatePackage?: { readonly id: string; readonly range?: string };
  readonly source?: string;
}

export interface NugetHistorySnapshot {
  readonly id: string;
  readonly capturedAt: string;
  readonly complete: boolean;
  readonly pages: readonly string[];
  readonly entries: readonly NugetHistorySnapshotEntry[];
}

export interface NugetVersionHistorySnapshotsFile {
  readonly schemaVersion: "ebb.nuget-version-history.snapshots.v1";
  readonly snapshots: readonly NugetHistorySnapshot[];
}

const REASONS = new Set<NuGetReason>(["CriticalBugs", "Legacy", "Other"]);

export function validateNugetHistorySnapshotsFile(value: unknown): NugetVersionHistorySnapshotsFile {
  const fail = (message: string): never => {
    throw new Error(`Invalid NuGet version history snapshots: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<NugetVersionHistorySnapshotsFile>;
  if (input.schemaVersion !== "ebb.nuget-version-history.snapshots.v1") return fail("unexpected schemaVersion");
  if (!Array.isArray(input.snapshots) || input.snapshots.length < 2) return fail("needs at least two snapshots");
  for (const [index, snapshot] of (input.snapshots as readonly NugetHistorySnapshot[]).entries()) {
    if (!snapshot || typeof snapshot !== "object") return fail(`snapshots[${index}] is not an object`);
    if (typeof snapshot.id !== "string" || !NUGET_PACKAGE_ID.test(snapshot.id))
      return fail(`snapshots[${index}].id must be a valid NuGet package ID`);
    if (typeof snapshot.capturedAt !== "string" || !isIsoDate(snapshot.capturedAt))
      return fail(`snapshots[${index}].capturedAt must be YYYY-MM-DD`);
    if (typeof snapshot.complete !== "boolean") return fail(`snapshots[${index}].complete must be a boolean`);
    if (!Array.isArray(snapshot.pages) || snapshot.pages.length === 0)
      return fail(`snapshots[${index}].pages must be non-empty`);
    if (!snapshot.pages.every((url) => typeof url === "string" && url.startsWith("https://")))
      return fail(`snapshots[${index}].pages must be https URLs`);
    if (!Array.isArray(snapshot.entries) || snapshot.entries.length === 0)
      return fail(`snapshots[${index}].entries must be non-empty`);
    const keys = new Set<string>();
    let prior: string | undefined;
    for (const entry of snapshot.entries as readonly NugetHistorySnapshotEntry[]) {
      if (!entry || typeof entry !== "object" || typeof entry.version !== "string")
        return fail(`snapshots[${index}] has an invalid version`);
      const key = recordKey(snapshot.id, entry.version);
      if (keys.has(key)) return fail(`snapshots[${index}] repeats ${entry.version}`);
      keys.add(key);
      if (prior !== undefined && compare(prior, entry.version) >= 0)
        return fail(`snapshots[${index}] entries must be sorted by NuGet version`);
      prior = entry.version;
      if (typeof entry.listed !== "boolean") return fail(`snapshots[${index}] ${entry.version} needs listed`);
      if (!Array.isArray(entry.reasons) || entry.reasons.some((reason) => !REASONS.has(reason)))
        return fail(`snapshots[${index}] ${entry.version} has invalid reasons`);
      if (entry.message !== undefined && typeof entry.message !== "string")
        return fail(`snapshots[${index}] ${entry.version} has an invalid message`);
      if (
        entry.alternatePackage !== undefined &&
        (typeof entry.alternatePackage.id !== "string" ||
          !NUGET_PACKAGE_ID.test(entry.alternatePackage.id) ||
          (entry.alternatePackage.range !== undefined && typeof entry.alternatePackage.range !== "string"))
      )
        return fail(`snapshots[${index}] ${entry.version} has an invalid alternate package`);
      if (entry.source !== undefined && (typeof entry.source !== "string" || !snapshot.pages.includes(entry.source)))
        return fail(`snapshots[${index}] ${entry.version} source must be one of its pages`);
    }
  }
  return input as NugetVersionHistorySnapshotsFile;
}

export async function readNugetHistorySnapshotsFile(
  path = NUGET_VERSION_HISTORY_SNAPSHOTS_PATH,
): Promise<NugetVersionHistorySnapshotsFile> {
  return validateNugetHistorySnapshotsFile(JSON.parse(await readFile(path, "utf8")) as unknown);
}

function snapshotFromHistory(snapshot: NugetHistorySnapshot): NugetRegistrationSnapshot {
  const source = snapshot.pages[0]!;
  const entries: NugetVersionRecord[] = snapshot.entries.map((entry) => ({
    id: snapshot.id,
    purl: `pkg:nuget/${snapshot.id}`,
    version: entry.version,
    key: recordKey(snapshot.id, entry.version),
    listed: entry.listed,
    reasons: [...entry.reasons],
    ...(entry.message === undefined ? {} : { message: entry.message }),
    ...(entry.alternatePackage === undefined ? {} : { alternatePackage: { ...entry.alternatePackage } }),
    source: entry.source ?? source,
  }));
  return {
    id: snapshot.id,
    purl: `pkg:nuget/${snapshot.id}`,
    pages: [...snapshot.pages],
    complete: snapshot.complete,
    entries,
    digest: snapshotDigest(snapshot.pages, entries),
  };
}

export interface NugetCorrections {
  snapshots: number;
  preserved: number;
  added: number;
  withdrawn: number;
  reinstated: number;
  changed: number;
  unchanged: number;
}

/** Replay fixed snapshots in order. Earlier answers are never rewritten and a partial page withdraws nothing. */
export function nugetCorrectionsSummary(file: NugetVersionHistorySnapshotsFile): NugetCorrections {
  const summary: NugetCorrections = {
    snapshots: file.snapshots.length,
    preserved: 0,
    added: 0,
    withdrawn: 0,
    reinstated: 0,
    changed: 0,
    unchanged: 0,
  };
  const withdrawnEver = new Set<string>();
  let current: NugetRegistrationSnapshot | undefined;
  for (const snapshot of file.snapshots) {
    const next = snapshotFromHistory(snapshot);
    if (!current) {
      current = next;
      continue;
    }
    const revision = reconcileNugetSnapshots(current, next);
    if (!revision.complete) {
      summary.preserved++;
      summary.unchanged += revision.unchanged.length;
      continue;
    }
    for (const key of revision.added) {
      if (withdrawnEver.has(key)) summary.reinstated++;
      else summary.added++;
    }
    for (const key of revision.withdrawn) {
      withdrawnEver.add(key);
      summary.withdrawn++;
    }
    summary.changed += revision.changed.length;
    summary.unchanged += revision.unchanged.length;
    current = next;
  }
  return summary;
}

export interface NugetVersionHistoryCase {
  readonly purl: string;
  readonly version: string;
  readonly rules: readonly string[];
}

function matchingRules(rules: readonly RegistryV2Rule[], purl: string, version: string): RegistryV2Rule[] {
  const identity = purlIdentity(purl);
  return rules.filter(
    (rule) => rule.event === "deprecated" && purlIdentity(rule.purl) === identity && versContains(rule.vers, version),
  );
}

function alternateCovered(rule: RegistryV2Rule, alternate: { id: string; range?: string }): boolean {
  const expected = alternate.range === undefined ? undefined : alternateVers(alternate.range);
  if (alternate.range !== undefined && expected === undefined) return false;
  return (
    rule.replacements?.some((replacement) => {
      if (purlIdentity(replacement.purl) !== purlIdentity(`pkg:nuget/${alternate.id}`)) return false;
      const target = replacement.vers ?? "vers:nuget/*";
      if (expected === undefined) return true;
      if (target === expected) return true;
      const { constraints } = parseVers(target);
      return (
        constraints.length === 1 && constraints[0]?.comparator === "=" && versContains(expected, constraints[0].version)
      );
    }) ?? false
  );
}

export interface NugetVersionHistoryCoverageItem {
  readonly key: string;
  readonly purl: string;
  readonly version: string;
  readonly listed: boolean;
  readonly state: "verified" | "unresolved";
  readonly reasons: readonly NuGetReason[];
  readonly alternatePackage?: { id: string; range?: string };
  readonly rules: string[];
  readonly evidence: { ruleId: string; title: string; url: string; archiveUrl?: string; accessedAt?: string }[];
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

/** Build the checked-in coverage report from the frozen selection, baseline, registration snapshots and registry. */
export function nugetVersionHistoryCoverageReport(input: {
  selection: NugetVersionHistorySelection;
  baseline: NugetVersionHistoryBaseline;
  snapshots: readonly NugetRegistrationSnapshot[];
  registry: Pick<RegistryV2, "rules">;
  cases: readonly NugetVersionHistoryCase[];
  measuredAt: string;
  corrections?: NugetCorrections;
  replayIdentical: boolean;
}) {
  const { selection, baseline, snapshots, registry, cases, measuredAt } = input;
  if (baseline.selectionDigest !== selection.digest)
    throw new Error("The NuGet version history baseline does not match the frozen selection.");
  if (baseline.inputDigest !== nugetVersionHistoryInputDigest(selection))
    throw new Error("The NuGet version history baseline does not match the selection inputs.");
  const replayedKeys = nugetVersionHistoryEligibleKeys(snapshots);
  if (
    replayedKeys.length !== baseline.eligibleKeys.length ||
    replayedKeys.some((key, index) => key !== baseline.eligibleKeys[index])
  )
    throw new Error("Replay produced different eligible keys than the frozen baseline.");
  const records = new Map(snapshots.flatMap(({ entries }) => entries.map((entry) => [entry.key, entry] as const)));
  const items: NugetVersionHistoryCoverageItem[] = baseline.eligibleKeys.map((key) => {
    const record = records.get(key);
    if (!record) throw new Error(`The frozen record ${key} is missing from the replay snapshots.`);
    const matched = matchingRules(registry.rules, record.purl, record.version);
    const alternate = record.alternatePackage;
    const verified =
      record.listed &&
      matched.some((rule) => (alternate === undefined ? true : alternateCovered(rule, alternate))) &&
      (alternate === undefined || alternate.range === undefined || alternateVers(alternate.range) !== undefined);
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
      purl: record.purl,
      version: record.version,
      listed: record.listed,
      state: verified ? "verified" : "unresolved",
      reasons: record.reasons,
      ...(alternate === undefined ? {} : { alternatePackage: alternate }),
      rules: matched.map(({ id }) => id).sort(),
      evidence,
    };
  });
  const covered = items.filter(({ state }) => state === "verified");
  const unresolved = items.filter(({ state }) => state === "unresolved");
  const cohortPurls = new Set(selection.packages.map(({ purl }) => purlIdentity(purl)));
  const cohortRules = registry.rules.filter(
    (rule) => rule.event === "deprecated" && cohortPurls.has(purlIdentity(rule.purl)),
  );
  const cohortRuleIds = new Set(cohortRules.map(({ id }) => id));
  const relevantCases = cases.filter(
    ({ purl, rules }) =>
      cohortPurls.has(purlIdentity(purl)) && (rules.some((id) => cohortRuleIds.has(id)) || !rules.length),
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
  const reason = (item: NugetVersionHistoryCoverageItem): string => {
    if (!item.listed) return "unlisted version: NuGet hides it, so it is not a deprecated range";
    if (!item.rules.length) return "no promoted rule matches the observed deprecation";
    if (
      item.alternatePackage &&
      item.alternatePackage.range !== undefined &&
      !alternateVers(item.alternatePackage.range)
    )
      return "the publisher alternate range cannot be represented as vers";
    return "no promoted rule carries the stated alternate package and range";
  };
  return metric({
    measuredAt,
    commit: null,
    selection: {
      path: "tools/importers/selection/nuget-version-history.json",
      query: selection.selectionQuery,
      cursor: selection.cursor,
      capturedAt: selection.capturedAt,
      digest: selection.digest,
    },
    baseline: {
      path: NUGET_VERSION_HISTORY_BASELINE_PATH,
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
      listed: item.listed,
      reason: reason(item),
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
    replay: { identicalOnRepeat: input.replayIdentical },
    ...(input.corrections ? { corrections: input.corrections } : {}),
    evidence: [
      ...new Map(
        covered
          .flatMap(({ key, purl, version, rules, evidence }) =>
            evidence.map((entry) => ({
              key,
              purl,
              version,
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
