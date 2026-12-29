import { checkLineState, type ReleaseLineState } from "./line-states.js";
import { unpatchedAfterEol } from "./data-update/unpatched.js";
import { checkRuntimeSupport, loadedRuntimeSupport, type RuntimeSupport } from "./data-update/runtime-support.js";
import { judgeStatement, loadedSupportStatements, type SupportStatement } from "./support-statement.js";
import { fullRule, verdictReaders } from "./packed/verdict-rules.js";
/**
 * `check(purlOrName, version, asOf?)`: one answer for a component's lifecycle status.
 * The result type stays small so a later stable model can extend it without breaking callers.
 */

import { BUNDLED_ECOSYSTEMS } from "./data/ecosystems.js";
import { isCpeInput, resolveCpe } from "./cpe.js";
import {
  getDataLoader,
  getDataLoaderVersion,
  loadEcosystemSync,
  loadSupportContextData,
  ruleEcosystems,
} from "./data/load.js";
import { productsFromRules, productVersionScopeCount, rankProductsForName } from "./product-name.js";
import type { ProductRecord } from "./product-name.js";
import { registeredRuleAlias } from "./purl-alias.js";
import { normalizePurl, parsePurl, purlIdentity } from "./purl.js";
import { deadlineForVersion, isComponentRule, lifecycleEventPrecedence } from "./registry.js";
import type { LifecycleEvent, RegistryV2Rule } from "./registry.js";
import { confidenceOf } from "./confidence.js";
import { evaluateRuleConsequences } from "./consequences.js";
import {
  daysLeft as daysUntil,
  RESULT_SCHEMA_VERSION,
  type Result,
  type ResultEvent,
  type ResultMatch,
  type ResultStatus,
} from "./result.js";
import { getCompiledVers } from "./vers/compile.js";
import { checkUnmaintained, loadedUnmaintained, type UnmaintainedEvidence } from "./data-update/unmaintained.js";
import { parseVersLenient, validateVersVersions, VersError, versContains, versionScheme } from "./vers.js";
import type { VersRange } from "./vers.js";
import { coversAfter } from "./vers/covers.js";
import {
  normalizeSupportContext,
  resolveSupportContext,
  type SupportContext,
  type SupportContextClaim,
  type SupportContextData,
  type SupportContextFix,
  type SupportContextSnapshot,
} from "./support-context.js";

/** Thrown when a product name is unknown or matches more than one package. */
export class CheckError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CheckError";
  }
}

/** A lifecycle verdict, or `ok` when no rule matches. */
export type CheckStatus = ResultStatus;

/** The event on a matching rule, which is any verdict except `ok`. */
export type CheckEvent = ResultEvent;

/** One lifecycle rule that matches the component version. */
export type CheckMatch = ResultMatch;

/** Lifecycle status, matching rules, and the original version string. */
export type CheckResult = Result;

/** An answer for a component whose version is unknown. */
export interface VersionlessCheckResult {
  /** A proven lifecycle verdict, a request for a version, or no component rules. */
  status: Exclude<CheckStatus, "ok"> | "version-dependent" | "no-data";
  /** Null because neither the caller nor the PURL supplies a version. */
  version: null;
  /** Confirmed matches whose rules cover every version. */
  matches: CheckMatch[];
  /** Possible rules when a version is required to resolve the verdict. */
  candidateRuleIds?: string[];
  /** Observations about maintenance, independent of the lifecycle verdict. */
  unmaintainedEvidence?: UnmaintainedEvidence[];
  /** Latest package release, independent of the version checked. */
  runtimeSupport?: RuntimeSupport;
  /** Runtime compatibility on the observation date. */
  runtimeStatus?: "no-data" | "compatible" | "stranded";
  /** Present only when every admitted runtime line has ended. */
  stranded?: true;
  /** UTC reference day, when supplied. */
  asOf?: string;
}

/** Options for evaluating components against the current lifecycle rules. */
export interface CheckOptions {
  /** UTC calendar day (YYYY-MM-DD) for deadline countdowns. */
  asOf?: string;
  /** Explicit deployment context for independent support-layer coverage. */
  context?: SupportContext;
  /** Release line states to report beside the verdict, as `<registry>.lines.jsonl.gz` rows. */
  lineStates?: readonly ReleaseLineState[];
}

/** @internal Snapshot identity of the active data being queried. */
export function supportContextSnapshot(): { snapshot: SupportContextSnapshot; key: string } {
  const loader = getDataLoader() as DataLoaderWithInfo;
  const info = loader.info;
  const snapshot: SupportContextSnapshot = {
    source: typeof info?.source === "string" ? info.source : "custom",
    version: typeof info?.version === "string" ? info.version : null,
    contentDigest: typeof info?.contentDigest === "string" ? info.contentDigest : null,
  };
  return {
    snapshot,
    key: `${getDataLoaderVersion()}|${snapshot.source}|${snapshot.version}|${snapshot.contentDigest}`,
  };
}

interface DataLoaderWithInfo {
  readonly info?: {
    readonly source?: unknown;
    readonly version?: unknown;
    readonly contentDigest?: unknown;
  };
}

/** @internal */
export function supportContextIdentity(
  purlOrName: string,
  cpe: ReturnType<typeof resolveCpe> | undefined,
): string | undefined {
  if (cpe) return cpe.purl ? purlIdentity(parsePurl(normalizePurl(cpe.purl))) : undefined;
  if (purlOrName.toLowerCase().startsWith("pkg:")) {
    return purlIdentity(parsePurl(normalizePurl(purlOrName)));
  }
  try {
    return purlIdentity(parsePurl(normalizePurl(resolveProductName(purlOrName))));
  } catch {
    return undefined;
  }
}

function supportContextData(identity: string): SupportContextData {
  const ecosystems = ruleEcosystems(identity, registeredRuleAlias(identity));
  const claims: SupportContextClaim[] = [];
  const fixes: SupportContextFix[] = [];
  for (const ecosystem of ecosystems) {
    const data = loadSupportContextData(ecosystem);
    if (!data) continue;
    claims.push(...data.claims);
    if (data.fixes) fixes.push(...data.fixes);
  }
  return { claims, fixes };
}

/** @internal Resolve the old positional day and the options object to the same input. */
export function checkReferenceDay(options?: CheckOptions | string): string | undefined {
  return typeof options === "object" && options !== null ? options.asOf : options;
}

/** @internal Only resolve an embedded version when no explicit version was supplied. */
export function versionForCheck(purlOrName: string, version?: string): string | undefined {
  if (version !== undefined || !purlOrName.toLowerCase().startsWith("pkg:")) return version;
  return parsePurl(normalizePurl(purlOrName)).version;
}

function trimVersionPrefix(version: string): string {
  return version.trim().replace(/^[vV]/, "");
}

/**
 * Trims whitespace, drops a leading `v`, and strips build metadata (`+…`)
 * so common spellings compare the same. Does not change `versContains`.
 */
export function normalizeVersionInput(version: string): string {
  const value = trimVersionPrefix(version);
  const plus = value.indexOf("+");
  return plus === -1 ? value : value.slice(0, plus);
}

let rulesByIdentity: Map<string, RegistryV2Rule[]> | undefined;
let allRulesByIdentity: Map<string, RegistryV2Rule[]> | undefined;
const unmaintainedByIdentity = new Map<string, UnmaintainedEvidence[]>();
const runtimeIndex = new Map<string, RuntimeSupport>();
const statementIndex = new Map<string, SupportStatement>();
const loadedEcosystems = new Set<string>();
const allIndexedRules: RegistryV2Rule[] = [];
/** Product catalog for bare-name resolution (same shape lookup builds). */
let productCatalog: ProductRecord[] | undefined;
/** The active data loader version sequence the current index was built from. */
let indexedVersion = -1;
const fullBuckets = new WeakMap<readonly RegistryV2Rule[], readonly RegistryV2Rule[]>();

function fullBucket(bucket: readonly RegistryV2Rule[]): readonly RegistryV2Rule[] {
  let rules = fullBuckets.get(bucket);
  // A bucket can still grow as other ecosystems are indexed.
  if (!rules || rules.length !== bucket.length) {
    rules = bucket.map(fullRule);
    fullBuckets.set(bucket, rules);
  }
  return rules;
}

function pushRule(index: Map<string, RegistryV2Rule[]>, identity: string, rule: RegistryV2Rule): void {
  const bucket = index.get(identity);
  if (bucket) bucket.push(rule);
  else index.set(identity, [rule]);
}

/**
 * Ensures that the requested ecosystems have been loaded and added to the active index.
 * Only reads and validates ecosystems that have not yet been loaded.
 */
function ensureEcosystemsLoaded(ecosystems: Iterable<string>): void {
  const version = getDataLoaderVersion();
  if (indexedVersion !== version) {
    rulesByIdentity = new Map();
    allRulesByIdentity = new Map();
    allIndexedRules.length = 0;
    unmaintainedByIdentity.clear();
    runtimeIndex.clear();
    statementIndex.clear();
    loadedEcosystems.clear();
    productCatalog = undefined;
    indexedVersion = version;
  }
  rulesByIdentity ??= new Map();
  allRulesByIdentity ??= new Map();

  let addedNew = false;
  for (const ecosystem of ecosystems) {
    if (loadedEcosystems.has(ecosystem)) continue;
    const packed = verdictReaders.get(getDataLoader())?.(ecosystem);
    const rules = packed?.rules ?? loadEcosystemSync(ecosystem);
    for (const row of (packed ? packed.runtimeSupport : loadedRuntimeSupport.get(ecosystem)) ?? [])
      runtimeIndex.set(row.purl, row);
    for (const row of (packed ? packed.supportStatements : loadedSupportStatements.get(ecosystem)) ?? [])
      statementIndex.set(row.purl, row);
    for (const row of (packed ? packed.unmaintained : loadedUnmaintained.get(ecosystem)) ?? []) {
      const current = unmaintainedByIdentity.get(row.purl) ?? [];
      current.push(...row.evidence);
      unmaintainedByIdentity.set(row.purl, current);
    }
    loadedEcosystems.add(ecosystem);
    addedNew = true;
    for (const rule of rules) {
      allIndexedRules.push(rule);
      const identity = purlIdentity(rule.purl);
      if (rule.runtimeSupport) runtimeIndex.set(identity, rule.runtimeSupport);
      pushRule(allRulesByIdentity, identity, rule);
      if (isComponentRule(rule)) pushRule(rulesByIdentity, identity, rule);
    }
  }
  if (addedNew) {
    productCatalog = undefined;
  }
}

/**
 * Active registries indexed by canonical package identity (`purlIdentity`), plus the product
 * catalog used for bare names. Uses {@link getActiveDataSync} so downloaded, verified data
 * participates the same way as in `lookup` / `bundledRules()`, while `check` stays synchronous
 * and offline (local files only).
 * @internal
 */
export function rulesIndex(): Map<string, RegistryV2Rule[]> {
  ensureEcosystemsLoaded(BUNDLED_ECOSYSTEMS);
  return new Map([...rulesByIdentity!].map(([key, rules]) => [key, rules.map(fullRule)]));
}

/**
 * Returns every rule registered for a canonical `identity` (`purlIdentity`), including
 * symbol-level rules, from the active-data index shared with {@link check}.
 * @internal Shared with `rulesFor`.
 */
export function resolveAllRulesForIdentity(identity: string): readonly RegistryV2Rule[] {
  const alias = registeredRuleAlias(identity);
  ensureEcosystemsLoaded(ruleEcosystems(identity, alias));
  return fullBucket(allRulesByIdentity?.get(identity) ?? allRulesByIdentity?.get(alias ?? identity) ?? []);
}

/**
 * Map a bare product name to its purl with lookup's alias table and ranking. A clear widest
 * match wins; a tie on version scope count stays ambiguous and throws.
 */
function resolveProductName(name: string): string {
  ensureEcosystemsLoaded(BUNDLED_ECOSYSTEMS);
  productCatalog ??= productsFromRules(allIndexedRules);
  const ranked = rankProductsForName(name, productCatalog);
  if (ranked.length === 0) throw new CheckError(`Unknown product "${name}".`);
  const widest = ranked[0] as ProductRecord;
  if (ranked.length === 1 || productVersionScopeCount(widest) > productVersionScopeCount(ranked[1] as ProductRecord)) {
    return widest.purl;
  }
  throw new CheckError(
    `Ambiguous product name "${name}". Matches: ${ranked.map((product) => `"${product.purl}"`).join(", ")}.`,
  );
}

/**
 * Every version-level lifecycle rule that could apply to `purlOrName`, before version matching.
 * A `pkg:…` input is parsed and normalised like lookup; a bare name uses lookup's alias and
 * ranking helpers. Unknown purls return an empty list; unknown or ambiguous names throw;
 * invalid purls throw.
 */
export function resolveCandidateRules(purlOrName: string): readonly RegistryV2Rule[] {
  return verdictCandidates(purlOrName).rules.map(fullRule);
}

/** Common lookup for direct and aliased results. @internal */
export function checkCandidates(purlOrName: string): CheckCandidates {
  const result = verdictCandidates(purlOrName);
  return { ...result, rules: result.rules.map(fullRule) };
}

interface CheckCandidates {
  rules: readonly RegistryV2Rule[];
  matchedVia?: "alias";
  evidence?: readonly UnmaintainedEvidence[] | undefined;
  runtime?: RuntimeSupport | undefined;
  statement?: SupportStatement | undefined;
}

function verdictCandidates(
  purlOrName: string,
  cpe = isCpeInput(purlOrName) ? resolveCpe(purlOrName) : undefined,
): CheckCandidates {
  if (cpe) {
    return cpe.purl ? { ...verdictCandidates(cpe.purl), matchedVia: "alias" } : { rules: [] };
  }
  if (purlOrName.toLowerCase().startsWith("pkg:")) {
    // User-typed PURLs may need recommended remediation (e.g. mixed-case qualifier keys).
    const identity = purlIdentity(parsePurl(normalizePurl(purlOrName)));
    const alias = registeredRuleAlias(identity);
    ensureEcosystemsLoaded(ruleEcosystems(identity, alias));
    const direct = rulesByIdentity?.get(identity);
    const runtime = runtimeIndex.get(identity);
    const evidence = unmaintainedByIdentity.get(identity);
    const statement = statementIndex.get(identity);
    if (direct) return { rules: direct, evidence, runtime, statement };
    return alias && !allRulesByIdentity?.has(identity)
      ? {
          rules: rulesByIdentity?.get(alias) ?? [],
          matchedVia: "alias",
          runtime: runtime ?? runtimeIndex.get(alias),
          evidence: evidence ?? unmaintainedByIdentity.get(alias),
          statement: statement ?? statementIndex.get(alias),
        }
      : { rules: [], evidence, runtime, statement };
  }
  const identity = purlIdentity(resolveProductName(purlOrName));
  return {
    rules: rulesByIdentity?.get(identity) ?? [],
    runtime: runtimeIndex.get(identity),
    evidence: unmaintainedByIdentity.get(identity),
    statement: statementIndex.get(identity),
  };
}

/** Registry events use longer names; the check result keeps the short forms from the signature. */
const checkEventByLifecycle: Record<LifecycleEvent, CheckEvent> = {
  deprecated: "deprecated",
  "end-of-support": "unsupported",
  "end-of-life": "end-of-life",
  removed: "removed",
  "scheduled-end-of-life": "scheduled",
  "end-of-active-support": "scheduled",
  "end-of-extended-support": "scheduled",
};

/** Most serious event first — shared by `status` and match ordering. */
const statusPrecedence: readonly CheckEvent[] = lifecycleEventPrecedence.map((event) => checkEventByLifecycle[event]);

/** Schemes whose versions keep `+`, `~`, and epochs that {@link normalizeVersionInput} would remove. */
const RAW_VERSION_SCHEMES: ReadonlySet<string> = new Set(["pypi", "deb", "rpm", "apk", "lexicographic"]);

const FINISHED_LINE_EVENTS: ReadonlySet<LifecycleEvent> = new Set([
  "end-of-life",
  "end-of-support",
  "removed",
  "end-of-extended-support",
]);

function ruleVersionText(scheme: string, version: string, normalizedVersion: string): string {
  if (scheme === "maven") return trimVersionPrefix(version);
  return RAW_VERSION_SCHEMES.has(scheme) ? version : normalizedVersion;
}

/** @internal Match with the rule's scheme, retaining significant PEP 440 local labels and distro revisions. */
export function ruleMatchesVersion(rule: RegistryV2Rule, version: string, normalizedVersion: string): boolean {
  const range = getCompiledVers(rule);
  return versContains(range, ruleVersionText(range.scheme, version, normalizedVersion));
}

/**
 * @internal True when an unmatched version sorts before the lower bound of every finished release line.
 * A finished rule without a finite lower bound covers older versions, so the answer is false.
 */
export function beforeOldestFinishedLine(
  rules: readonly RegistryV2Rule[],
  version: string,
  normalizedVersion: string,
): boolean {
  let finished = false;
  for (const rule of rules) {
    if (!FINISHED_LINE_EVENTS.has(rule.event)) continue;
    const range = getCompiledVers(rule);
    const first = range.constraints.find(({ comparator }) => comparator !== "!=");
    if (range.all || !first || !["=", ">=", ">"].includes(first.comparator)) return false;
    finished = true;
    const order = versionScheme(range.scheme).compare(
      ruleVersionText(range.scheme, version, normalizedVersion),
      first.version,
    );
    if (first.comparator === ">" ? order > 0 : order >= 0) return false;
  }
  return finished;
}

/** Reject empty / whitespace-only input before any range compare. */
function requireVersionInput(version: string): string {
  const normalised = normalizeVersionInput(version);
  if (!normalised) throw new VersError(`Invalid version "${version}".`);
  return normalised;
}

const SHA_MAP_PATH = "registry/github-actions-shas.json";
const COMMIT_SHA = /^[0-9a-f]{40}$/i;

interface ShaMapDocument {
  actions?: Record<string, Record<string, string>>;
}

let shaMapCache: Record<string, Record<string, string>> | null | undefined;
let shaMapVersion = -1;

function getShaMap(): Record<string, Record<string, string>> | undefined {
  const version = getDataLoaderVersion();
  if (shaMapVersion !== version) {
    shaMapCache = undefined;
    shaMapVersion = version;
  }
  if (shaMapCache !== undefined) return shaMapCache ?? undefined;
  try {
    const raw = getDataLoader().readSync?.(SHA_MAP_PATH) as ShaMapDocument | undefined;
    shaMapCache = raw && typeof raw === "object" && raw.actions && typeof raw.actions === "object" ? raw.actions : null;
  } catch {
    shaMapCache = null;
  }
  return shaMapCache ?? undefined;
}

/**
 * Normalizes `version` and resolves a 40-character GitHub commit SHA to a verified release
 * version via the active SHA map, or throws {@link VersError} when no mapping exists.
 * @internal Shared with `asOf` and `createEbb`.
 */
export function resolveVersionForCheck(purlOrName: string, version: string): string {
  const normalised = requireVersionInput(version);
  if (!COMMIT_SHA.test(normalised) || !purlOrName.toLowerCase().startsWith("pkg:")) {
    return normalised;
  }
  const parsed = parsePurl(normalizePurl(purlOrName));
  if ((parsed.type !== "github" && parsed.type !== "githubactions") || !parsed.namespace || !parsed.name) {
    return normalised;
  }
  const repo = `${parsed.namespace}/${parsed.name}`.toLowerCase();
  const tag = getShaMap()?.[repo]?.[normalised.toLowerCase()];
  if (!tag) {
    throw new VersError(`Commit SHA "${normalised}" for "${repo}" has no verified release tag mapping.`);
  }
  return requireVersionInput(tag);
}

/** @internal Returns a month-precision lifecycle deadline when declared by the rule. */
export function endOfLifeMonthFromRule(rule: RegistryV2Rule): string | undefined {
  if (typeof rule.endOfLifeMonth === "string") return rule.endOfLifeMonth;
  for (const [key, value] of Object.entries(rule)) {
    if (!key.startsWith("x-") || typeof value !== "object" || value === null) continue;
    const month = (value as Record<string, unknown>).endOfLifeMonth;
    if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) return month;
  }
  return undefined;
}

function toCheckMatch(
  rule: RegistryV2Rule,
  date: string | null,
  asOf: string | undefined,
  matchedVia?: "alias",
): CheckMatch {
  rule = fullRule(rule);
  const endOfLifeMonth = endOfLifeMonthFromRule(rule);
  const match: CheckMatch = {
    ruleId: rule.id,
    ...(matchedVia ? { matchedVia } : {}),
    event: checkEventByLifecycle[rule.event],
    date,
    // Without an explicit asOf there is no clock-free countdown; leave daysLeft null.
    daysLeft: asOf === undefined ? null : daysUntil(date, asOf),
    replacement: rule.replacement ?? null,
    sources: rule.sources,
    reviewedAt: rule.provenance.reviewedAt,
    confidence: confidenceOf(rule),
  };
  const observation = unpatchedAfterEol(rule, asOf);
  if (observation) match.unpatchedAfterEol = observation;
  if (endOfLifeMonth !== undefined) {
    match.datePrecision = "month";
  }
  if (rule.replacements && rule.replacements.length > 0) {
    match.replacements = rule.replacements;
  }
  if (rule.noSuccessor) match.noSuccessor = rule.noSuccessor;
  if (rule.migration) match.migration = rule.migration;
  if (rule.requires) match.requires = rule.requires;
  if (rule.consequences?.length) {
    const consequences = evaluateRuleConsequences(rule, asOf);
    if (consequences) match.consequences = consequences;
  }
  return match;
}

export function statusFromMatches(matches: readonly CheckMatch[]): CheckStatus {
  if (matches.length === 0) return "ok";
  return statusPrecedence.find((event) => matches.some((match) => match.event === event)) ?? matches[0]!.event;
}

/**
 * Most serious event first ({@link lifecycleEventPrecedence}), then earliest
 * date; undated rules sort after dated ones. Equal keys keep input order.
 */
export function orderMatches(matches: readonly CheckMatch[]): CheckMatch[] {
  return matches
    .map((match, index) => ({ match, index }))
    .sort((a, b) => {
      const byEvent = statusPrecedence.indexOf(a.match.event) - statusPrecedence.indexOf(b.match.event);
      if (byEvent !== 0) return byEvent;
      if (a.match.date === null && b.match.date === null) return a.index - b.index;
      if (a.match.date === null) return 1;
      if (b.match.date === null) return -1;
      if (a.match.date < b.match.date) return -1;
      if (a.match.date > b.match.date) return 1;
      return a.index - b.index;
    })
    .map(({ match }) => match);
}

/** @internal Check only universal component rules when no version can be evaluated. */
export function checkWithoutVersion(
  candidates: readonly RegistryV2Rule[],
  asOf: string | undefined,
  matchedVia?: "alias",
  evidence: readonly UnmaintainedEvidence[] = [],
  runtime?: RuntimeSupport,
): VersionlessCheckResult {
  const universal = candidates.filter((rule) => getCompiledVers(rule).all);
  const context = {
    version: null,
    ...(asOf !== undefined ? { asOf } : {}),
    ...checkUnmaintained(evidence, universal, asOf),
    ...checkRuntimeSupport(runtime, asOf),
  };
  const matches = orderMatches(
    universal.map((rule) =>
      toCheckMatch(
        rule,
        (rule.releaseLineDeadlines ?? rule["x-release-line-deadlines"]) ? null : (rule.deadline ?? null),
        asOf,
        matchedVia,
      ),
    ),
  );
  const status = statusFromMatches(matches);
  if (status !== "ok") return { ...context, status, matches };
  if (candidates.length === 0) return { ...context, status: "no-data", matches };
  return { ...context, status: "version-dependent", matches, candidateRuleIds: candidates.map((rule) => rule.id) };
}

/**
 * Judges a package at `version` against the active lifecycle rules. Offline; no network.
 * Synchronous: reads active data via {@link getActiveDataSync}, so the first call can block
 * the event loop while the data file is read; later calls use the cached index.
 * `purlOrName` may be a package URL, CPE 2.3 identifier or product name. Bare names
 * use the same alias table and ranking as lookup; a tie on rule count throws {@link CheckError}.
 * Uses the same verified download-or-bundled set as lookup once that data is active.
 * Keeps every candidate whose version range contains the normalised version,
 * ordered by event seriousness then deadline.
 * Known packages with no matching rule return `status: "ok"` and unknown purls `status: "no-data"`, both with
 * `matches: []`. Unknown or ambiguous product names throw {@link CheckError}.
 * The result keeps the original `version`. Pass `asOf` (`YYYY-MM-DD`) to measure
 * `daysLeft` on each match; omit it to keep the two-argument contract (`daysLeft` is then
 * always `null`, and `asOf` is omitted from the result). An invalid `asOf` throws.
 */
export function check(purlOrName: string, version: string, options?: CheckOptions | string): CheckResult;
export function check(
  purlOrName: string,
  version?: string,
  options?: CheckOptions | string,
): CheckResult | VersionlessCheckResult;
export function check(
  purlOrName: string,
  versionInput?: string,
  options?: CheckOptions | string,
): CheckResult | VersionlessCheckResult {
  const asOf = checkReferenceDay(options);
  // Validate asOf even when no rule matches, so callers never see an unchecked day.
  if (asOf !== undefined) daysUntil(null, asOf);
  const explicitContext = typeof options === "object" && options !== null ? options.context : undefined;
  const normalizedSupport = normalizeSupportContext(purlOrName, explicitContext);
  const cpe = isCpeInput(purlOrName) ? resolveCpe(purlOrName) : undefined;
  const { rules: candidates, matchedVia, evidence, runtime, statement } = verdictCandidates(purlOrName, cpe);
  const version = cpe ? (versionInput ?? cpe.version) : versionForCheck(purlOrName, versionInput);
  if (version === undefined) return checkWithoutVersion(candidates, asOf, matchedVia, evidence, runtime);
  const normalised = resolveVersionForCheck(purlOrName, version);
  const effectiveVersion = normalised === normalizeVersionInput(version) ? version : normalised;
  const matchingRules = candidates.filter((rule) => ruleMatchesVersion(rule, effectiveVersion, normalised));
  const extRule = matchingRules.find((rule) => rule.event === "end-of-extended-support");
  const extendedSupportUntil = extRule?.deadline;
  const matches = orderMatches(
    matchingRules.map((rule) => toCheckMatch(rule, deadlineForVersion(rule, normalised) ?? null, asOf, matchedVia)),
  );
  let status: CheckStatus = candidates.length === 0 ? "no-data" : statusFromMatches(matches);
  let reason: CheckResult["reason"];
  if (status === "ok" && beforeOldestFinishedLine(candidates, effectiveVersion, normalised)) {
    status = "no-data";
    reason = "before-oldest-line";
  }
  if (extendedSupportUntil) {
    if (asOf !== undefined) {
      if (asOf >= extendedSupportUntil) {
        status = "end-of-life";
      } else if (status === "end-of-life") {
        status = "unsupported";
      }
    } else if (status === "end-of-life") {
      status = "unsupported";
    }
  }
  let supportContext: CheckResult["supportContext"];
  if (normalizedSupport.requested) {
    const identity = supportContextIdentity(purlOrName, cpe);
    if (identity) {
      const { snapshot, key } = supportContextSnapshot();
      const data = supportContextData(identity);
      supportContext = resolveSupportContext({
        purl: identity,
        version,
        normalizedVersion: normalised,
        ...(asOf !== undefined ? { asOf } : {}),
        context: normalizedSupport.context,
        snapshot,
        snapshotKey: key,
        claims: data.claims,
        fixes: data.fixes,
      });
    }
  }
  const result: CheckResult = {
    schemaVersion: RESULT_SCHEMA_VERSION,
    ...checkUnmaintained(evidence, matchingRules, asOf),
    ...checkRuntimeSupport(runtime, asOf),
    status,
    matches,
    version,
    ...(asOf !== undefined ? { asOf } : {}),
    ...(extendedSupportUntil !== undefined ? { extendedSupportUntil } : {}),
    ...(reason !== undefined ? { reason } : {}),
    ...(candidates.length === 0 ? { coverage: "none" as const } : {}),
    ...(supportContext !== undefined ? { supportContext } : {}),
    ...(typeof options === "object" && options?.lineStates
      ? checkLineState(options.lineStates, supportContextIdentity(purlOrName, cpe), normalised, asOf)
      : {}),
  };
  // Assigned afterwards: one more spread in the literal costs memory across large `checkAll` runs.
  if (statement && reason === undefined) Object.assign(result, judgeStatement(statement, status, normalised));
  return result;
}

/** How a declared version range relates to the lifecycle rules of a component. */
export type RangeStatus = "affected" | "partly-affected" | "unaffected" | "no-data";

/** A rule that applies to some of the range. */
export type RangeMatch = CheckMatch & {
  /** Whether this rule alone covers every version in the range. */
  overlap: "full" | "partial";
};

/** The verdict for a declared version range. */
export interface RangeCheckResult {
  /** Result format version, as on {@link CheckResult}. */
  schemaVersion: CheckResult["schemaVersion"];
  /** `affected` only when the matching rules together cover the whole range. */
  status: RangeStatus;
  /** The range as supplied. */
  range: string;
  /** Rules that apply to some of the range, most serious event first. */
  matches: RangeMatch[];
  /** UTC reference day, when supplied. */
  asOf?: string;
  /** Present when no rule exists for the component. */
  coverage?: "none";
}

/**
 * Splits the version line at every constraint of `ranges` into points and the open gaps between them.
 * Membership in any of the ranges is constant inside each cell. Returns one `contains` test per cell.
 */
function rangeCells(ranges: readonly VersRange[], scheme: ReturnType<typeof versionScheme>) {
  const { compare } = scheme;
  const boundaries = ranges.flatMap((range) => range.constraints.map(({ version }) => version));
  return [
    (range: VersRange) => coversAfter(range, compare),
    ...boundaries.flatMap((boundary) => [
      (range: VersRange) => versContains(range, boundary),
      (range: VersRange) => coversAfter(range, compare, boundary),
    ]),
  ];
}

/**
 * Judges a declared VERS range, such as `vers:npm/>=2.0.0|<3.0.0`, against the active lifecycle rules.
 * Offline and synchronous, like {@link check}.
 * A range is `affected` when the matching rules cover all of it, `partly-affected` when they cover
 * some of it, `unaffected` when they cover none of it, and `no-data` when the component has no rule
 * or its rules order versions differently from the range.
 * @throws VersError for an invalid range; PurlError, CheckError or EbbError as {@link check} does.
 */
export function checkRange(purlOrName: string, range: string, options?: CheckOptions): RangeCheckResult {
  const asOf = options?.asOf;
  if (asOf !== undefined) daysUntil(null, asOf);
  const declared = parseVersLenient(range);
  validateVersVersions(declared);
  const scheme = versionScheme(declared.scheme);
  const { rules: candidates, matchedVia, statement } = verdictCandidates(purlOrName);
  const comparable = candidates
    .map((rule) => ({ rule, compiled: getCompiledVers(rule) }))
    .filter(({ compiled }) => compiled.all || versionScheme(compiled.scheme) === scheme);
  const listed = statement?.listed === undefined ? undefined : parseVersLenient(statement.listed);
  const bounds = [declared, ...comparable.map(({ compiled }) => compiled), ...(listed ? [listed] : [])];
  const cells = rangeCells(bounds, scheme).filter((contains) => contains(declared));
  const hits = comparable
    .map(({ rule, compiled }) => ({ rule, covered: cells.map((contains) => contains(compiled)) }))
    .filter(({ covered }) => covered.includes(true));
  const matches = orderMatches(
    hits.map(({ rule, covered }) => ({
      ...toCheckMatch(
        rule,
        (rule.releaseLineDeadlines ?? rule["x-release-line-deadlines"]) ? null : (rule.deadline ?? null),
        asOf,
        matchedVia,
      ),
      overlap: covered.every(Boolean) ? "full" : "partial",
    })),
  ) as RangeMatch[];
  let status: RangeStatus = "unaffected";
  if (cells.length > 0 && cells.every((_, index) => hits.some(({ covered }) => covered[index]))) status = "affected";
  // An incomparable rule could cover what the others leave open, so it cannot be ruled out.
  else if (candidates.length === 0 || comparable.length < candidates.length) status = "no-data";
  else if (hits.length > 0) status = "partly-affected";
  // "unaffected" would read as supported, so the statement must name every version no rule covers.
  else if (statement && !(listed && cells.every((contains) => contains(listed)))) status = "no-data";
  return {
    schemaVersion: RESULT_SCHEMA_VERSION,
    status,
    range,
    matches,
    ...(asOf !== undefined ? { asOf } : {}),
    ...(candidates.length === 0 ? { coverage: "none" as const } : {}),
  };
}
