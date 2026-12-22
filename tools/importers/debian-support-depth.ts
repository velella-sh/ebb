import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { purlIdentity } from "../../src/purl.js";
import { isIsoDate, type RegistryV2 } from "../../src/registry.js";
import {
  normalizeSupportContext,
  resolveSupportContext,
  type SupportContextClaim,
  type SupportContextData,
  type SupportContextSource,
  type SupportContextStatus,
} from "../../src/support-context.js";
import { versContains } from "../../src/vers.js";
import { metric } from "../metrics/header.js";
import {
  debianSupportListArchiveUrl,
  isDebianVersion,
  resolveDebianSourceBuilds,
  type DebianSourceBuild,
  type DebianSourceBuildResolution,
  type DebianSupportSuite,
} from "./distro-packages.js";
import type { DebianSupportDepthSelection, DebianSupportDepthInput } from "./selection/debian-support-depth.js";
import { DEBIAN_SUPPORT_DEPTH_SELECTION_PATH } from "./selection/debian-support-depth.js";
import { ImporterError, type Importer, type ImporterContext } from "./types.js";

export const DEBIAN_SUPPORT_DEPTH_ID = "debian-support-depth";
export const DEBIAN_SUPPORT_DEPTH_RECORDING_PATH = "tests/importers/recordings/debian-support-depth/recording.json";
export const DEBIAN_SUPPORT_DEPTH_BASELINE_PATH = "tests/importers/recordings/debian-support-depth/baseline.json";
export const DEBIAN_SUPPORT_DEPTH_CASES_PATH = "tests/importers/recordings/debian-support-depth/cases.json";

const SHA256 = /^[a-f0-9]{64}$/u;

export type DebianSupportRowKind = "limited" | "non-supported" | "supported";

export interface DebianSupportRow {
  readonly kind: DebianSupportRowKind;
  readonly suite: DebianSupportSuite;
  /** Source package name or anchored PCRE pattern when `pattern` is true. */
  readonly source: string;
  readonly pattern: boolean;
  readonly line: number;
  readonly pointer: string;
  readonly details: string;
  /** Present for `non-supported` rows. */
  readonly lastSupportedVersion?: string;
  /** Present for `non-supported` rows. */
  readonly endDate?: string;
}

export interface DebianSupportMalformedRow {
  readonly suite: DebianSupportSuite;
  readonly line: number;
  readonly pointer: string;
  readonly source: string;
  readonly reason: string;
}

export interface ParsedDebianSupportList {
  readonly rows: readonly DebianSupportRow[];
  readonly malformed: readonly DebianSupportMalformedRow[];
}

const SUPPORT_STATUSES = new Set<string>(["limited", "non-supported", "supported"]);
const PATTERN_CHARACTER = /[*?[\](){}^$|\\]/u;
const DEBIAN_SOURCE_NAME = /^[a-z0-9][a-z0-9+.-]*$/u;

function linePointer(line: number): string {
  return `/lines/${line}`;
}

/** Debian's check-support-status matches source names with anchored PCRE patterns (`grep -P -x`). */
export function debianSupportPattern(pattern: string): RegExp {
  return new RegExp(`^(?:${pattern})$`, "u");
}

export function matchesDebianSupportPattern(pattern: string, source: string): boolean {
  try {
    return debianSupportPattern(pattern).test(source);
  } catch {
    return false;
  }
}

export function looksLikeDebianSupportPattern(source: string): boolean {
  return PATTERN_CHARACTER.test(source);
}

/** Parse one debian-security-support exception list, keeping line pointers and malformed rows separate. */
export function parseDebianSupportList(suite: DebianSupportSuite, body: string): ParsedDebianSupportList {
  const rows: DebianSupportRow[] = [];
  const malformed: DebianSupportMalformedRow[] = [];
  const lines = body.split(/\r?\n/u);
  for (const [index, rawLine] of lines.entries()) {
    const line = index + 1;
    const pointer = linePointer(line);
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const tokens = trimmed.split(/\s+/u);
    const source = tokens[0] ?? "";
    const status = tokens[1];
    const fail = (reason: string) => malformed.push({ suite, line, pointer, source, reason });
    if (!source) {
      fail("row has no source package name");
      continue;
    }
    const pattern = looksLikeDebianSupportPattern(source);
    if (pattern) {
      try {
        if (source.length > 200) throw new Error("pattern too long");
        debianSupportPattern(source);
      } catch {
        fail("source pattern is not a valid regular expression");
        continue;
      }
    } else if (!DEBIAN_SOURCE_NAME.test(source)) {
      fail("source package name is not a Debian source name");
      continue;
    }
    if (!status || !SUPPORT_STATUSES.has(status)) {
      fail(status ? `unknown support status "${status}"` : "row has no support status");
      continue;
    }
    if (status === "non-supported") {
      const lastSupportedVersion = tokens[2];
      const endDate = tokens[3];
      if (!lastSupportedVersion || !isDebianVersion(lastSupportedVersion)) {
        fail("non-supported row needs a Debian last supported version and an ISO end date");
        continue;
      }
      if (!endDate || !isIsoDate(endDate)) {
        fail("non-supported row needs a Debian last supported version and an ISO end date");
        continue;
      }
      rows.push({
        kind: "non-supported",
        suite,
        source,
        pattern,
        line,
        pointer,
        details: tokens.slice(4).join(" "),
        lastSupportedVersion,
        endDate,
      });
    } else {
      rows.push({
        kind: status as "limited" | "supported",
        suite,
        source,
        pattern,
        line,
        pointer,
        details: tokens.slice(2).join(" "),
      });
    }
  }
  return { rows, malformed };
}

export interface DebianSupportDepthUnresolved {
  readonly kind: "malformed-exception" | "unresolved-build" | "missing-build" | "no-exception" | "skipped-scope";
  readonly suite: string;
  readonly source?: string;
  readonly binary?: string;
  readonly pointer: string;
  readonly reason: string;
}

export interface DebianSupportDepthAnalysis {
  readonly claims: readonly SupportContextClaim[];
  readonly builds: readonly DebianSourceBuild[];
  readonly malformed: readonly DebianSupportMalformedRow[];
  readonly unresolved: readonly DebianSupportDepthUnresolved[];
  readonly skippedScopes: readonly { readonly scope: string; readonly reason: string }[];
  readonly notes: readonly string[];
}

function previousDay(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

function buildExceptionSources(
  suite: DebianSupportSuite,
  row: DebianSupportRow,
  listInput: DebianSupportDepthInput,
  build: DebianSourceBuild,
  madisonInput: DebianSupportDepthInput,
): SupportContextSource[] {
  const listSource = {
    title: `Debian ${suite} security support exceptions`,
    url: listInput.url,
    accessedAt: listInput.accessedAt,
    archiveUrl: debianSupportListArchiveUrl(suite),
    archivedAt: listInput.accessedAt,
    pointer: row.pointer,
  };
  const buildSource = {
    title: `Debian madison metadata for ${build.source} in ${suite}`,
    url: madisonInput.url,
    accessedAt: madisonInput.accessedAt,
    pointer: build.pointer,
  };
  return [listSource, buildSource];
}

function conditionSuffix(details: string): string {
  return details ? `: ${details}` : ".";
}

/** Pure claim drafting for one resolved binary and its exception row. */
export function debianSupportClaimsForBuild(input: {
  readonly suite: DebianSupportSuite;
  readonly row: DebianSupportRow;
  readonly build: DebianSourceBuild;
  readonly listInput: DebianSupportDepthInput;
  readonly madisonInput: DebianSupportDepthInput;
}): SupportContextClaim[] {
  const { suite, row, build, listInput, madisonInput } = input;
  const purl = `pkg:deb/debian/${build.binary}`;
  const scope = { distribution: "debian", release: suite };
  const sources = buildExceptionSources(suite, row, listInput, build, madisonInput);
  const base = `distro.debian.${suite}.${build.binary}`;
  if (row.kind === "limited") {
    return [
      {
        id: `${base}.limited`,
        layer: "distribution",
        purl,
        vers: "vers:deb/*",
        status: "unsupported",
        scope,
        conditions: [`Debian ${suite} security support for ${row.source} is limited${conditionSuffix(row.details)}`],
        sources,
      },
    ];
  }
  if (row.kind === "supported") {
    return [
      {
        id: `${base}.supported`,
        layer: "distribution",
        purl,
        vers: "vers:deb/*",
        status: "supported",
        scope,
        conditions: [`Debian ${suite} records ${row.source} as supported${conditionSuffix(row.details)}`],
        sources,
      },
    ];
  }
  const last = row.lastSupportedVersion!;
  const endDate = row.endDate!;
  const before = previousDay(endDate);
  const detail = row.details ? ` Details: ${row.details}` : "";
  return [
    {
      id: `${base}.supported-before-${endDate}`,
      layer: "distribution",
      purl,
      vers: `vers:deb/<=${last}`,
      status: "supported",
      scope,
      effectiveTo: before,
      conditions: [
        `Debian ${suite} security support for ${row.source} covers versions up to ${last} through ${before}.${detail}`,
      ],
      sources,
    },
    {
      id: `${base}.ended-${endDate}`,
      layer: "distribution",
      purl,
      vers: `vers:deb/<=${last}`,
      status: "end-of-life",
      scope,
      effectiveFrom: endDate,
      conditions: [
        `Debian ${suite} security support for ${row.source} ended on ${endDate} at version ${last}.${detail}`,
      ],
      sources,
    },
    {
      id: `${base}.unsupported-after-last-supported`,
      layer: "distribution",
      purl,
      vers: `vers:deb/>${last}`,
      status: "unsupported",
      scope,
      conditions: [
        `Debian ${suite} lists ${row.source} as non-supported after last supported version ${last} (support ended ${endDate}).${detail}`,
      ],
      sources,
    },
  ];
}

function exceptionRowForSource(
  source: string,
  parsed: ParsedDebianSupportList,
): { row?: DebianSupportRow; malformed: DebianSupportMalformedRow[]; ambiguous?: DebianSupportRow[] } {
  const malformed = parsed.malformed.filter(
    ({ source: raw }) =>
      raw && (raw === source || (looksLikeDebianSupportPattern(raw) && matchesDebianSupportPattern(raw, source))),
  );
  const supported = parsed.rows.find(
    (row) => row.kind === "supported" && matchesDebianSupportPattern(row.source, source),
  );
  if (supported) return { row: supported, malformed };
  const matching = parsed.rows.filter(
    (row) => row.kind !== "supported" && matchesDebianSupportPattern(row.source, source),
  );
  if (matching.length === 0) return { malformed };
  const first = matching[0]!;
  const conflicting = matching.some(
    (row) =>
      row.kind !== first.kind ||
      row.lastSupportedVersion !== first.lastSupportedVersion ||
      row.endDate !== first.endDate ||
      row.details !== first.details,
  );
  return conflicting ? { malformed, ambiguous: matching } : { row: first, malformed };
}

/** Fetch the frozen inputs through the importer kit and derive support claims plus unresolved records. */
export async function analyzeDebianSupportDepth(
  selection: DebianSupportDepthSelection,
  context: ImporterContext,
): Promise<DebianSupportDepthAnalysis> {
  const parsedBySuite = new Map<DebianSupportSuite, ParsedDebianSupportList>();
  const listInputs = new Map<DebianSupportSuite, DebianSupportDepthInput>();
  const resolutions = new Map<string, DebianSourceBuildResolution>();
  const madisonInputs = new Map<string, DebianSupportDepthInput>();
  const builds: DebianSourceBuild[] = [];
  const unresolved: DebianSupportDepthUnresolved[] = [];

  for (const input of selection.inputs) {
    const body = await context.fetchText(input.url);
    if (input.kind === "exception-list") {
      const suite = input.suite as DebianSupportSuite;
      listInputs.set(suite, input);
      parsedBySuite.set(suite, parseDebianSupportList(suite, body));
    } else {
      const source = input.source!;
      const key = `${input.suite}:${source}`;
      madisonInputs.set(key, input);
      const resolution = resolveDebianSourceBuilds(source, input.suite, body);
      resolutions.set(key, resolution);
      builds.push(...resolution.builds);
      for (const item of resolution.unresolved) {
        unresolved.push({
          kind: "unresolved-build",
          suite: input.suite,
          source,
          ...(item.binary ? { binary: item.binary } : {}),
          pointer: item.pointer,
          reason: item.reason,
        });
      }
    }
  }

  for (const [suite, parsed] of parsedBySuite) {
    for (const item of parsed.malformed) {
      unresolved.push({
        kind: "malformed-exception",
        suite,
        ...(item.source ? { source: item.source } : {}),
        pointer: item.pointer,
        reason: item.reason,
      });
    }
  }

  const targets = selection.inputs.filter(
    (input): input is DebianSupportDepthInput & { source: string } => input.kind === "source-builds",
  );
  const claims: SupportContextClaim[] = [];
  const matchedPatterns = new Set<string>();
  for (const target of targets) {
    const suite = target.suite as DebianSupportSuite;
    const source = target.source;
    const parsed = parsedBySuite.get(suite)!;
    const listInput = listInputs.get(suite)!;
    const resolution = resolutions.get(`${suite}:${source}`)!;
    for (const row of parsed.rows)
      if (looksLikeDebianSupportPattern(row.source) && matchesDebianSupportPattern(row.source, source))
        matchedPatterns.add(`${suite}:${row.source}`);
    const { row, malformed, ambiguous } = exceptionRowForSource(source, parsed);
    if (resolution.builds.length === 0) {
      unresolved.push({
        kind: "missing-build",
        suite,
        source,
        pointer: target.pointer,
        reason: `madison metadata returned no binary builds for ${source}`,
      });
      continue;
    }
    if (ambiguous) {
      for (const build of resolution.builds) {
        unresolved.push({
          kind: "unresolved-build",
          suite,
          source,
          binary: build.binary,
          pointer: build.pointer,
          reason: `ambiguous exception rows at ${[...new Set(ambiguous.map(({ pointer }) => pointer))].join(", ")}`,
        });
      }
      continue;
    }
    if (malformed.length > 0) {
      for (const build of resolution.builds) {
        unresolved.push({
          kind: "malformed-exception",
          suite,
          source,
          binary: build.binary,
          pointer: malformed[0]!.pointer,
          reason: malformed[0]!.reason,
        });
      }
      continue;
    }
    if (!row) {
      for (const build of resolution.builds) {
        unresolved.push({
          kind: "no-exception",
          suite,
          source,
          binary: build.binary,
          pointer: build.pointer,
          reason: `no Debian ${suite} exception applies to ${source}`,
        });
      }
      continue;
    }
    const madisonInput = madisonInputs.get(`${suite}:${source}`)!;
    for (const build of resolution.builds) {
      claims.push(...debianSupportClaimsForBuild({ suite, row, build, listInput, madisonInput }));
    }
  }

  const skippedScopes: { scope: string; reason: string }[] = [];
  for (const [suite, parsed] of parsedBySuite) {
    for (const row of parsed.rows) {
      if (!looksLikeDebianSupportPattern(row.source)) continue;
      if (matchedPatterns.has(`${suite}:${row.source}`)) continue;
      skippedScopes.push({
        scope: `${suite}:${row.source}`,
        reason: "no selected source package matches the pattern",
      });
    }
  }
  skippedScopes.sort((left, right) => left.scope.localeCompare(right.scope));

  for (const skipped of selection.skippedScopes) {
    if (!skippedScopes.some(({ scope }) => scope === skipped.scope))
      skippedScopes.push({ scope: skipped.scope, reason: skipped.reason });
  }
  skippedScopes.sort((left, right) => left.scope.localeCompare(right.scope));
  for (const skipped of skippedScopes) {
    unresolved.push({
      kind: "skipped-scope",
      suite: skipped.scope.split(":")[0]!,
      pointer: "/skippedScopes",
      reason: `${skipped.scope}: ${skipped.reason}`,
    });
  }

  claims.sort((left, right) => left.id.localeCompare(right.id, "en"));
  unresolved.sort(
    (left, right) =>
      left.suite.localeCompare(right.suite) ||
      left.pointer.localeCompare(right.pointer) ||
      (left.binary ?? "").localeCompare(right.binary ?? "") ||
      left.reason.localeCompare(right.reason),
  );
  const notes: string[] = [];
  const sources = new Set(targets.map(({ source }) => source));
  notes.push(
    `Resolved ${builds.length} binary build${builds.length === 1 ? "" : "s"} for ${sources.size} source package target${sources.size === 1 ? "" : "s"}; drafted ${claims.length} suite-scoped support claim${claims.length === 1 ? "" : "s"}.`,
  );
  for (const skipped of skippedScopes)
    notes.push(`Skipped Debian ${skipped.scope} exception pattern: ${skipped.reason}.`);
  for (const item of unresolved) {
    if (item.kind === "no-exception" && item.binary && item.binary !== item.source) continue;
    if (item.kind === "no-exception")
      notes.push(`No Debian ${item.suite} exception applies to ${item.source}; its builds stay unchanged.`);
    else if (item.kind === "malformed-exception" && !item.binary)
      notes.push(`Malformed Debian ${item.suite} exception at ${item.pointer}: ${item.reason}.`);
  }
  if (unresolved.some(({ kind }) => kind === "unresolved-build"))
    notes.push("Ambiguous or incomplete Debian build mappings stay unresolved and are not promoted.");
  return {
    claims,
    builds,
    malformed: [...parsedBySuite.values()].flatMap((parsed) => parsed.malformed),
    unresolved,
    skippedScopes,
    notes,
  };
}

export interface DebianSupportDepthOptions {
  /** Prior support context snapshot to keep when a source response is partial. */
  previous?: SupportContextData;
}

/** Debian limited and ended support exceptions linked to resolved binary builds per suite. */
export function debianSupportDepthImporter(
  selection: DebianSupportDepthSelection,
  options: DebianSupportDepthOptions = {},
): Importer {
  const sources = selection.inputs
    .filter(({ kind }) => kind === "exception-list")
    .map(({ suite, url }) => ({
      title: `Debian ${suite} security support exceptions`,
      url,
    }));
  return {
    id: DEBIAN_SUPPORT_DEPTH_ID,
    ecosystem: "distro",
    description:
      "Debian limited and ended package security support exceptions linked to exact binary builds and suites",
    sources,
    async import(context) {
      try {
        const analysis = await analyzeDebianSupportDepth(selection, context);
        return {
          rules: [],
          notes: [...analysis.notes],
          supportContext: { claims: [...analysis.claims] },
        };
      } catch (error) {
        if (
          options.previous &&
          error instanceof ImporterError &&
          !/request cap/u.test(error.message) &&
          !/^Invalid Debian/u.test(error.message)
        ) {
          return {
            rules: [],
            notes: [`A source response was incomplete (${error.message}); kept the prior support-context snapshot.`],
            supportContext: options.previous,
          };
        }
        throw error;
      }
    },
  };
}

export function debianSupportDepthInputDigest(selection: DebianSupportDepthSelection): string {
  return createHash("sha256")
    .update(
      selection.inputs
        .map(
          ({ kind, suite, source, url, accessedAt, sha256, pointer }) =>
            `${kind}\n${suite}\n${source ?? ""}\n${url}\n${accessedAt}\n${sha256}\n${pointer}`,
        )
        .sort()
        .join("\n"),
    )
    .digest("hex");
}

export interface DebianSupportDepthBaseline {
  readonly schemaVersion: "ebb.debian-support-depth.baseline.v1";
  readonly capturedAt: string;
  readonly selectionDigest: string;
  readonly inputDigest: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly eligibleKeys: readonly string[];
  readonly coveredKeys: readonly string[];
  readonly coverageDenominator: number;
  readonly coverageNumerator: number;
  readonly claimIds: readonly string[];
  readonly uniqueFacts: { readonly count: number; readonly keys: readonly string[] };
}

export function debianSupportDepthEligibleKeys(
  builds: readonly Pick<DebianSourceBuild, "suite" | "binary" | "version">[],
) {
  return [...new Set(builds.map((build) => `${build.suite}:${build.binary}@${build.version}`))].sort((left, right) =>
    left.localeCompare(right, "en"),
  );
}

export function validateDebianSupportDepthBaseline(
  value: unknown,
  selection?: DebianSupportDepthSelection,
  path = DEBIAN_SUPPORT_DEPTH_BASELINE_PATH,
): DebianSupportDepthBaseline {
  const fail = (message: string): never => {
    throw new Error(`Invalid Debian support depth baseline: ${path}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<DebianSupportDepthBaseline>;
  if (input.schemaVersion !== "ebb.debian-support-depth.baseline.v1") return fail("unexpected schemaVersion");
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
  if (!input.eligibleKeys.every((key) => typeof key === "string" && /^[a-z]+:[^@]+@.+$/u.test(key)))
    return fail("eligibleKeys must be suite:binary@version keys");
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
  if (!Array.isArray(input.claimIds) || !input.claimIds.every((id) => typeof id === "string" && id.trim()))
    return fail("claimIds must be a list of claim IDs");
  if (
    !input.uniqueFacts ||
    typeof input.uniqueFacts !== "object" ||
    input.uniqueFacts.count !== input.uniqueFacts.keys?.length ||
    !Array.isArray(input.uniqueFacts.keys) ||
    !input.uniqueFacts.keys.every((key) => typeof key === "string")
  )
    return fail("uniqueFacts must list its keys and count");
  if (selection) {
    if (input.selectionDigest !== selection.digest) return fail("selectionDigest does not match the selection");
    if (input.inputDigest !== debianSupportDepthInputDigest(selection))
      return fail("inputDigest does not match the selection inputs");
    if (JSON.stringify(input.cursor) !== JSON.stringify(selection.cursor))
      return fail("cursor does not match the selection");
  }
  return input as DebianSupportDepthBaseline;
}

export async function readDebianSupportDepthBaseline(
  path = DEBIAN_SUPPORT_DEPTH_BASELINE_PATH,
  selection?: DebianSupportDepthSelection,
): Promise<DebianSupportDepthBaseline> {
  return validateDebianSupportDepthBaseline(JSON.parse(await readFile(path, "utf8")) as unknown, selection, path);
}

export interface DebianSupportDepthCase {
  readonly id: string;
  readonly purl: string;
  readonly version: string;
  readonly asOf: string;
  readonly context: { readonly distribution: string; readonly release: string; readonly architecture?: string };
  readonly layers?: Record<string, SupportContextStatus>;
  readonly status?: SupportContextStatus;
  readonly claims?: readonly string[];
}

function claimSignature(claim: SupportContextClaim): string {
  return JSON.stringify({
    id: claim.id,
    layer: claim.layer,
    purl: claim.purl,
    vers: claim.vers,
    status: claim.status,
    scope: claim.scope,
    effectiveFrom: claim.effectiveFrom,
    effectiveTo: claim.effectiveTo,
    conditions: claim.conditions,
    sources: claim.sources.map(({ accessedAt: _accessedAt, ...source }) => source),
  });
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

/** Build the checked-in coverage report from the frozen selection, baseline, replay analysis and registry. */
export function debianSupportDepthCoverageReport(input: {
  readonly selection: DebianSupportDepthSelection;
  readonly baseline: DebianSupportDepthBaseline;
  readonly analysis: DebianSupportDepthAnalysis;
  readonly registry: Pick<RegistryV2, "supportContext">;
  readonly cases: readonly DebianSupportDepthCase[];
  readonly measuredAt: string;
  readonly replayIdentical: boolean;
  readonly secondReplayNoChanges?: boolean;
}) {
  const { selection, baseline, analysis, registry, cases, measuredAt } = input;
  if (baseline.selectionDigest !== selection.digest)
    throw new Error("The Debian support depth baseline does not match the frozen selection.");
  if (baseline.inputDigest !== debianSupportDepthInputDigest(selection))
    throw new Error("The Debian support depth baseline does not match the selection inputs.");
  const replayedKeys = debianSupportDepthEligibleKeys(analysis.builds);
  if (
    replayedKeys.length !== baseline.eligibleKeys.length ||
    replayedKeys.some((key, index) => key !== baseline.eligibleKeys[index])
  )
    throw new Error("Replay produced different eligible keys than the frozen baseline.");
  const registryClaims = new Map((registry.supportContext?.claims ?? []).map((claim) => [claim.id, claim]));
  const draftClaimsByPurl = new Map<string, SupportContextClaim[]>();
  for (const claim of analysis.claims) {
    const key = `${claim.scope?.release ?? ""}\n${claim.purl}`;
    draftClaimsByPurl.set(key, [...(draftClaimsByPurl.get(key) ?? []), claim]);
  }
  const items = baseline.eligibleKeys.map((key) => {
    const cut = key.lastIndexOf("@");
    const prefix = key.slice(0, cut);
    const version = key.slice(cut + 1);
    const colon = prefix.indexOf(":");
    const suite = prefix.slice(0, colon);
    const binary = prefix.slice(colon + 1);
    const purl = `pkg:deb/debian/${binary}`;
    const build = analysis.builds.find(
      (entry) => entry.suite === suite && entry.binary === binary && entry.version === version,
    );
    if (!build) throw new Error(`The frozen build ${key} is missing from the replay analysis.`);
    const draft = (draftClaimsByPurl.get(`${suite}\n${purl}`) ?? [])
      .filter((claim) => versContains(claim.vers, version))
      .sort((left, right) => left.id.localeCompare(right.id));
    const matched = draft.filter((claim) => {
      const current = registryClaims.get(claim.id);
      return current !== undefined && claimSignature(current) === claimSignature(claim);
    });
    const verified = draft.length > 0 && matched.length === draft.length;
    const claims = draft
      .filter((claim) => registryClaims.has(claim.id))
      .map((claim) => claim.id)
      .sort();
    const evidence = matched.flatMap((claim) =>
      (registryClaims.get(claim.id)?.sources ?? []).map((source) => ({
        claimId: claim.id,
        title: source.title,
        url: source.url,
        ...(source.archiveUrl ? { archiveUrl: source.archiveUrl } : {}),
        ...(source.archivedAt ? { archivedAt: source.archivedAt } : {}),
        ...(source.accessedAt ? { accessedAt: source.accessedAt } : {}),
        ...(source.pointer ? { pointer: source.pointer } : {}),
      })),
    );
    const uniqueEvidence = [
      ...new Map(evidence.map((entry) => [`${entry.claimId}\n${entry.url}\n${entry.pointer ?? ""}`, entry])).values(),
    ];
    const unresolvedInfo = analysis.unresolved.find(
      (entry) => entry.kind === "no-exception" && entry.suite === suite && entry.binary === binary,
    );
    return {
      key,
      suite,
      binary,
      purl,
      version,
      source: build.source,
      sourceVersion: build.sourceVersion,
      architectures: [...build.architectures],
      state: verified ? ("verified" as const) : ("unresolved" as const),
      claims,
      evidence: uniqueEvidence,
      ...(unresolvedInfo
        ? { reason: unresolvedInfo.reason }
        : verified
          ? {}
          : { reason: "no promoted support claim matches this build" }),
    };
  });
  const covered = items.filter(({ state }) => state === "verified");
  const unresolvedItems = items.filter(({ state }) => state === "unresolved");
  const cohortClaimIds = analysis.claims.map(({ id }) => id).sort();
  const promotedCohortClaims = cohortClaimIds.filter((id) => registryClaims.has(id));
  const addedClaims = promotedCohortClaims.filter((id) => !baseline.claimIds.includes(id));
  const malformedAndAmbiguous = analysis.unresolved.filter(
    ({ kind }) =>
      kind === "malformed-exception" ||
      kind === "unresolved-build" ||
      kind === "missing-build" ||
      kind === "skipped-scope",
  );
  const unresolvedRecords = [
    ...unresolvedItems.map((item) => ({
      kind: "build" as const,
      key: item.key,
      suite: item.suite,
      source: item.source,
      binary: item.binary,
      reason: item.reason ?? "no promoted support claim matches this build",
    })),
    ...malformedAndAmbiguous.map((item) => ({
      kind: item.kind,
      ...(item.source ? { source: item.source } : {}),
      ...(item.binary ? { binary: item.binary } : {}),
      suite: item.suite,
      pointer: item.pointer,
      reason: item.reason,
    })),
  ];
  const sources = selection.inputs.map(({ kind, suite, source, url, accessedAt, sha256, pointer }) => ({
    kind,
    suite,
    ...(source ? { source } : {}),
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
  const checkedCases = cases.map((item) => {
    const normalized = normalizeSupportContext(item.purl, item.context).context;
    const report = resolveSupportContext({
      purl: purlIdentity(item.purl),
      version: item.version,
      normalizedVersion: item.version,
      asOf: item.asOf,
      context: normalized,
      snapshot: { source: "bundled", version: null, contentDigest: null },
      snapshotKey: "coverage",
      claims: registry.supportContext?.claims ?? [],
      fixes: registry.supportContext?.fixes,
    });
    const layer = report.layers.find((entry) => entry.layer === "distribution")!;
    const actualStatus = layer.status as SupportContextStatus;
    const expectedStatus =
      item.status ?? Object.entries(item.layers ?? {}).find(([key]) => key === "distribution")?.[1] ?? "unknown";
    const actualClaims = item.claims === undefined ? undefined : layer.claims;
    const pass =
      actualStatus === expectedStatus &&
      (item.claims === undefined ||
        JSON.stringify([...(actualClaims ?? [])].sort()) === JSON.stringify([...item.claims].sort()));
    return {
      id: item.id,
      expectedStatus,
      actualStatus,
      expectedClaims: item.claims ?? [],
      actualClaims: layer.claims,
      pass,
    };
  });
  const verifiedCases = checkedCases.filter(({ pass }) => pass);
  const evidence = [
    ...new Map(
      covered
        .flatMap((item) =>
          item.evidence.map((entry) => ({
            key: item.key,
            suite: item.suite,
            purl: item.purl,
            version: item.version,
            claimId: entry.claimId,
            title: entry.title,
            url: entry.url,
            ...(entry.archiveUrl ? { archiveUrl: entry.archiveUrl } : {}),
            ...(entry.archivedAt ? { archivedAt: entry.archivedAt } : {}),
            ...(entry.accessedAt ? { accessedAt: entry.accessedAt } : {}),
            ...(entry.pointer ? { pointer: entry.pointer } : {}),
          })),
        )
        .map((entry) => [`${entry.key}\n${entry.claimId}\n${entry.url}\n${entry.pointer ?? ""}`, entry]),
    ).values(),
  ];
  return metric({
    measuredAt,
    commit: null,
    selection: {
      path: DEBIAN_SUPPORT_DEPTH_SELECTION_PATH,
      query: selection.selectionQuery,
      cursor: selection.cursor,
      capturedAt: selection.capturedAt,
      digest: selection.digest,
      skippedScopes: selection.skippedScopes,
    },
    baseline: {
      path: DEBIAN_SUPPORT_DEPTH_BASELINE_PATH,
      inputDigest: baseline.inputDigest,
      selectionDigest: baseline.selectionDigest,
      denominator: baseline.coverageDenominator,
      numerator: baseline.coverageNumerator,
      unresolved: baseline.coverageDenominator - baseline.coverageNumerator,
      claims: baseline.claimIds,
    },
    coverage: {
      numerator: covered.length,
      denominator: items.length,
      unknowns: unresolvedItems.length,
      rate: items.length ? covered.length / items.length : 0,
      growth,
      items,
    },
    uniqueVerifiedFacts: uniqueFacts,
    inventoryGrowth: {
      baselineClaims: baseline.claimIds.length,
      claims: promotedCohortClaims,
      addedClaims,
      verifiedFacts: growth,
    },
    unresolvedRecords,
    freshness: {
      measuredAt,
      maxAgeDays,
      oldest: oldest.accessedAt,
      days: Math.max(...sources.map(({ ageDays }) => ageDays)),
      stale: sources.filter(({ ageDays }) => ageDays > maxAgeDays).length,
      sources,
    },
    precision: {
      checkedCases: checkedCases.length,
      verifiedCases: verifiedCases.length,
      ratio: checkedCases.length ? verifiedCases.length / checkedCases.length : 0,
      cases: checkedCases,
    },
    replay: {
      identicalOnRepeat: input.replayIdentical,
      ...(input.secondReplayNoChanges === undefined ? {} : { secondReplayNoChanges: input.secondReplayNoChanges }),
    },
    evidence,
  });
}
