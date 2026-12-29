import type { RuntimeSupport } from "./data-update/runtime-support.js";
import type {
  ConsequenceMilestoneDefinition,
  EvidenceSource,
  MigrationGuidance,
  ReplacementItem,
  ReplacementKind,
  ReplacementRequirements,
  Severity,
  UsageMatcher,
} from "./domain.js";
import { severityValues } from "./domain.js";
import type { RuleConfidence } from "./confidence.js";
import { parsePurl, purlIdentity } from "./purl.js";
import type { SupportContextData } from "./support-context.js";
import type { SupportStatement } from "./support-statement.js";
import { isMigrationGuidance, isUsageMatcher, RegistryValidationError, validateRegistry } from "./rule-guards.js";
import type { Registry, RegistryDefinition } from "./rule-guards.js";
import { parseVers, versContains, validateVersVersions, versionScheme } from "./vers/index.js";

import { publicationAge, type UnmaintainedEvidence, type UnmaintainedPackage } from "./data-update/unmaintained.js";

export const REGISTRY_V2_SCHEMA_VERSION = "ebb.registry.v2" as const;

/** Review window applied when a registry does not declare `freshness.maxReviewAgeDays`. */
export const DEFAULT_MAX_REVIEW_AGE_DAYS = 365;

export const lifecycleEvents = [
  "deprecated",
  "end-of-support",
  "end-of-life",
  "removed",
  "scheduled-end-of-life",
  "end-of-active-support",
  "end-of-extended-support",
] as const;
/** Lifecycle event that a registry rule records. */
export type LifecycleEvent = (typeof lifecycleEvents)[number];

/**
 * Most serious lifecycle event first. `lookup` uses this for the primary status;
 * `check` maps it to `CheckEvent` for the same. Match sorting (#40) should reuse it.
 */
export const lifecycleEventPrecedence: readonly LifecycleEvent[] = [
  "end-of-life",
  "removed",
  "end-of-support",
  "deprecated",
  "scheduled-end-of-life",
  "end-of-active-support",
  "end-of-extended-support",
];

export const provenanceMethods = ["manual", "imported", "upstream"] as const;
/** Method used to establish a registry rule’s evidence. */
export type ProvenanceMethod = (typeof provenanceMethods)[number];

const provenanceCheckNames = [
  "schema",
  "rule-cases",
  "source-reachable",
  "date-on-source",
  "archive-verified",
  "second-source",
  "vendor-drift",
  "claim-on-source",
  "purl-canonical",
  "range-sane",
  "no-conflict",
  "no-duplicate",
  "successor-valid",
] as const;
const provenanceCheckResults = ["pass", "fail", "skipped"] as const;
const checkTool = /^[^@\s]+@(?:v?[0-9]+(?:[.][0-9]+)*(?:[-+][A-Za-z0-9.-]+(?:\+[A-Za-z0-9.-]+)*)?|[0-9a-fA-F]{7,64})$/;

/** Review and observation metadata for a registry rule. */
export interface Provenance {
  /** Date the evidence was last seen at its source (YYYY-MM-DD). */
  observedAt: string;
  /** Date the rule was last checked against its sources (YYYY-MM-DD). */
  reviewedAt: string;
  /** Identity of the person or automation that verified the evidence. */
  reviewer: string;
  /** How the rule was created or maintained. */
  method: ProvenanceMethod;
  /** Identities that verified the evidence. */
  reviewers?: string[];
  /** Importer that drafted the rule, when one did. */
  importer?: string;
  /** Version of the importer tool that drafted the rule. */
  importerVersion?: string;
  /** Recorded outcomes of evidence checks. */
  checks?: {
    /** Check that was performed or skipped. */
    check: (typeof provenanceCheckNames)[number];
    /** Outcome of the check. */
    result: (typeof provenanceCheckResults)[number];
    /** UTC calendar day associated with the outcome. */
    at: string;
    /** Name and version or commit of the check tool, separated by an at sign. */
    tool: string;
  }[];
}

/** iCalendar SEQUENCE is a nonnegative signed 32-bit integer. */
export function isCalendarSequence(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
}

export type { RuleConfidence, ReplacementItem, ReplacementKind };

/** One versioned lifecycle claim and its supporting evidence. */
export interface RegistryV2Rule {
  /** Stable registry identifier for the rule. */
  id: string;
  /** Registry ecosystem containing the rule. */
  ecosystem: string;
  /** Package URL identifying the affected component. */
  purl: string;
  /** VERS range identifying the affected versions. */
  vers: string;
  /** Lifecycle event established by the evidence. */
  event: LifecycleEvent;
  /** Short name of the lifecycle event as it applies to the component. */
  title: string;
  /** Explanation of the lifecycle claim. */
  summary: string;
  /** Severity assigned to the lifecycle event. */
  severity: Severity;
  /** Suggested replacement or migration target, when known. */
  replacement?: string;
  /** Structured replacement targets. */
  replacements?: ReplacementItem[];
  /** Lowest runtime versions the replacement works on, such as `{ "node": "18.0.0" }`. */
  requires?: ReplacementRequirements;
  /** Announced deadline as a UTC calendar day, when known. */
  deadline?: string;
  /** Per-line UTC deadlines, with major.minor taking precedence over major. */
  releaseLineDeadlines?: Record<string, string>;
  /** Vendor month when the exact day is unknown. */
  endOfLifeMonth?: string;
  /** Whether the published date is an estimate. */
  estimated?: boolean;
  /** Limit matching to observed source usage. */
  usageScope?: "source";
  /** Revision of the exported calendar event. */
  calendarSequence?: number;
  /** Day the vendor's release line started, as a UTC calendar day. Absent when no vendor source states it. */
  releaseDate?: string;
  /** True only when the vendor designates the release line as long-term support. Absent means no designation. */
  lts?: true;
  /** Explanation for relying on a single authoritative source. */
  singleSource?: { reason: "sole-publisher" | "second-source-unavailable"; note: string };
  /** Evidence that the vendor has not specified a deadline. */
  noDeadline?: { reason: "vendor-states-no-date" | "vendor-gives-no-date"; source: string; checkedAt: string };
  /** Evidence that the vendor has not specified a successor. */
  noSuccessor?: { reason: "vendor-names-none" | "removed-without-replacement"; source: string };
  /** How far this rule can be trusted. */
  confidence?: RuleConfidence;
  /** Written explanation for the confidence level (required when tentative). */
  confidenceNote?: string;
  /** Authoritative evidence for the lifecycle claim. */
  sources: EvidenceSource[];
  /** Optional observations scoped to the rule’s affected versions. */
  unmaintainedEvidence?: UnmaintainedEvidence[];
  /** Latest package release and its declared runtime compatibility. */
  runtimeSupport?: RuntimeSupport;
  /** Evidence-backed operational consequence milestones, independent of the legacy deadline. */
  consequences?: ConsequenceMilestoneDefinition[];
  /** Review and observation metadata supporting this rule. */
  provenance: Provenance;
  /** Migration guidance attached to the rule, when available. */
  migration?: MigrationGuidance;
  /** Usage metadata describing the affected component, when recorded. */
  usage?: UsageMatcher[];
  /** Previous rule ID if this rule was renamed. */
  renamedFrom?: string;
  /** Automated source check timestamp (YYYY-MM-DD). */
  sourceCheckedAt?: string;
  /** Automated source check status. */
  sourceStatus?: string;
  /** Canonical URL for this rule in the static API. */
  url?: string;
  /** Ecosystem matching hints such as `x-npm` or `x-github-actions`. */
  [extension: `x-${string}`]: Record<string, unknown>;
}

/** @internal True when a registry rule applies only to evidence of the represented use. */
export function isSourceUsageRule(rule: RegistryV2Rule): boolean {
  return (rule.usageScope ?? rule["x-usage"]?.scope) === "source";
}

/** @internal Whether this rule can contribute to a component's own lifecycle verdict. */
export function isComponentRule(rule: RegistryV2Rule): boolean {
  if (isSourceUsageRule(rule)) return false;
  if (rule.usage === undefined || rule.usage.some(({ kind }) => kind !== "symbol")) return true;
  return isBrowserSymbolRule(rule);
}

/** @internal A browser symbol PURL identifies an API usage directly. */
export function isBrowserSymbolRule(rule: RegistryV2Rule): boolean {
  const symbol = /^pkg:generic\/browser-extension\/(?:chrome|edge|firefox)\/symbol\/([^/]+)$/u.exec(rule.purl)?.[1];
  return (
    !!symbol &&
    !!rule.usage?.length &&
    rule.usage.every((matcher) => matcher.kind === "symbol" && !matcher.module && matcher.symbol === symbol)
  );
}

export interface RegistryV2 {
  schemaVersion: typeof REGISTRY_V2_SCHEMA_VERSION;
  ecosystem: string;
  freshness?: { maxReviewAgeDays: number };
  rules: RegistryV2Rule[];
  /** Package-wide observations, including packages without a lifecycle rule. */
  unmaintained?: UnmaintainedPackage[];
  /** Latest package release and its declared runtime compatibility. */
  runtimeSupport?: RuntimeSupport[];
  /** Source-linked upstream, distribution, managed-service and commercial coverage claims. */
  supportContext?: SupportContextData;
  /** What vendors say about supported lines that have no end date. */
  supportStatements?: SupportStatement[];
}

export interface StaleRule {
  ruleId: string;
  reviewedAt: string;
  ageDays: number;
  maxReviewAgeDays: number;
}

type UnknownRecord = Record<string, unknown>;

const REQUIRES_RUNTIMES: readonly string[] = ["node", "python"];
const REPLACEMENT_KINDS = new Set(["successor", "alternative", "upgrade"]);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RULE_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const EXTENSION = /^x-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RULE_FIELDS = new Set([
  "id",
  "ecosystem",
  "purl",
  "vers",
  "event",
  "title",
  "summary",
  "severity",
  "replacement",
  "replacements",
  "requires",
  "deadline",
  "releaseLineDeadlines",
  "endOfLifeMonth",
  "estimated",
  "usageScope",
  "calendarSequence",
  "releaseDate",
  "lts",
  "singleSource",
  "noDeadline",
  "noSuccessor",
  "confidence",
  "confidenceNote",
  "sources",
  "unmaintainedEvidence",
  "runtimeSupport",
  "consequences",
  "provenance",
  "migration",
  "usage",
  "renamedFrom",
  "sourceCheckedAt",
  "sourceStatus",
]);

/** Version schemes each PURL type may use. Types not listed accept any registered scheme. */
export const SCHEMES_BY_PURL_TYPE: Record<string, readonly string[]> = {
  npm: ["npm", "semver"],
  pypi: ["pypi"],
  golang: ["golang", "semver"],
  cargo: ["cargo", "semver"],
  maven: ["maven"],
  nuget: ["nuget"],
  gem: ["gem"],
  composer: ["composer", "semver"],
  github: ["semver", "pypi", "gem"], // Preserve version ordering for reviewed CPython and Ruby repository aliases.
};

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isExtensionKey(key: string): key is `x-${string}` {
  return EXTENSION.test(key);
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

/** Deadline for a version already matched by this rule. Grouped rules leave unverified lines undated. */
export function deadlineForVersion(rule: RegistryV2Rule, version: string): string | undefined {
  const deadlines = rule.releaseLineDeadlines ?? rule["x-release-line-deadlines"];
  if (!deadlines) return rule.deadline;
  const line = /^v?(?:0+!)?(\d+)(?:\.(\d+))?/i.exec(version.trim());
  if (!line) return undefined;
  const major = String(Number(line[1]));
  const minor = line[2] === undefined ? undefined : deadlines[`${major}.${Number(line[2])}`];
  const date = minor ?? deadlines[major];
  return isIsoDate(date) ? date : undefined;
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

type Problem = (message: string) => void;

/** The rule's id, and its ecosystem when it must match the registry's. */
function identityIssues(rule: UnknownRecord, problem: Problem, ecosystem: string | undefined): void {
  if (!isNonEmptyString(rule.id)) problem("id is required");
  else if (!RULE_ID.test(rule.id)) problem("id must use lowercase letters, numbers, dots, and hyphens");

  if (!isNonEmptyString(rule.ecosystem) || !SLUG.test(rule.ecosystem)) {
    problem("ecosystem is required and must be a lowercase slug");
  } else if (ecosystem !== undefined && rule.ecosystem !== ecosystem) {
    problem(`ecosystem "${rule.ecosystem}" does not match the registry ecosystem "${ecosystem}"`);
  }
}

/** Unknown fields, and extension keys whose value is not an object. */
function fieldKeyIssues(rule: UnknownRecord, problem: Problem): void {
  for (const key of Object.keys(rule)) {
    if (!RULE_FIELDS.has(key) && !EXTENSION.test(key)) problem(`unknown field "${key}"`);
    if (EXTENSION.test(key) && !isRecord(rule[key])) problem(`${key} must be an object`);
    const metadata = rule[key];
    if (key === "x-ical" && isRecord(metadata) && !isCalendarSequence(metadata.sequence)) {
      problem("x-ical.sequence must be a nonnegative signed 32-bit integer");
    }
  }
}

function requiresIssues(requires: unknown, problem: Problem): void {
  if (!isRecord(requires) || Object.keys(requires).length === 0) {
    problem("requires must be an object with at least one runtime");
    return;
  }
  for (const [runtime, minimum] of Object.entries(requires)) {
    if (!REQUIRES_RUNTIMES.includes(runtime)) problem(`requires has unknown runtime "${runtime}"`);
    else if (typeof minimum !== "string" || !/^\d+(?:\.\d+){0,2}$/.test(minimum)) {
      problem(`requires.${runtime} must be a version such as "18.0.0"`);
    }
  }
}

/** Title, summary, severity, event, replacement, and requires. */
function descriptionIssues(rule: UnknownRecord, problem: Problem): void {
  for (const field of ["title", "summary"] as const) {
    if (!isNonEmptyString(rule[field])) problem(`${field} is required`);
  }
  if (!severityValues.includes(rule.severity as Severity))
    problem(`severity must be one of ${severityValues.join(", ")}`);
  if (!lifecycleEvents.includes(rule.event as LifecycleEvent))
    problem(`event must be one of ${lifecycleEvents.join(", ")}`);
  if (rule.replacement !== undefined && !isNonEmptyString(rule.replacement)) {
    problem("replacement must be a non-empty string");
  }
  if (rule.requires !== undefined) requiresIssues(rule.requires, problem);
}

/** The deadline, and the announced date a scheduled end of life needs (decision 0010). */
function deadlineIssues(rule: UnknownRecord, problem: Problem): void {
  if (rule.deadline !== undefined && !isIsoDate(rule.deadline)) problem("deadline must be a valid date (YYYY-MM-DD)");
  if (rule.releaseDate !== undefined) {
    if (!isIsoDate(rule.releaseDate)) problem("releaseDate must be a valid date (YYYY-MM-DD)");
    else if (isIsoDate(rule.deadline) && rule.releaseDate > rule.deadline) {
      problem("releaseDate must not be later than the announced end");
    }
  }
  if (rule.lts !== undefined && rule.lts !== true)
    problem("lts must be true when present; omit it for lines without a vendor LTS designation");
  if (rule.calendarSequence !== undefined && !isCalendarSequence(rule.calendarSequence))
    problem("invalid calendarSequence");
  if (rule.usageScope !== undefined && rule.usageScope !== "source") problem("invalid usageScope");
  if (rule.estimated !== undefined && typeof rule.estimated !== "boolean") problem("estimated must be boolean");
  if (
    rule.endOfLifeMonth !== undefined &&
    (typeof rule.endOfLifeMonth !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(rule.endOfLifeMonth))
  )
    problem("invalid endOfLifeMonth");
  for (const key of ["releaseLineDeadlines", "x-release-line-deadlines"]) {
    const lines = rule[key];
    if (lines !== undefined && !isRecord(lines)) problem(key + " must be an object");
    if (isRecord(lines)) {
      if (
        Object.keys(lines).length === 0 ||
        Object.entries(lines).some(
          ([line, date]) => !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))?$/.test(line) || !isIsoDate(date),
        )
      ) {
        problem(key + " must map major or major.minor release lines to calendar dates");
      }
    }
  }
  if (rule.event === "end-of-active-support" && rule.deadline === undefined) {
    problem("an end-of-active-support rule needs the announced date as its deadline");
  }
  // An announced end of life that has not happened yet: it needs the announced date, and it must not fail a severity gate (decision 0010).
  if (rule.event !== "scheduled-end-of-life") return;
  if (rule.deadline === undefined) problem("a scheduled-end-of-life rule needs the announced date as its deadline");
  if (rule.severity !== "low") problem("a scheduled-end-of-life rule must have severity low");
}

/** Checks the purl and returns its type when it parses, so the version scheme can be matched to it. */
function purlIssues(rule: UnknownRecord, problem: Problem): string | undefined {
  if (!isNonEmptyString(rule.purl)) {
    problem("purl is required");
    return undefined;
  }
  try {
    const parsed = parsePurl(rule.purl);
    const identity = purlIdentity(parsed);
    if (identity !== rule.purl) problem(`purl must be canonical and version-less (expected "${identity}")`);
    return parsed.type;
  } catch (error) {
    problem(`purl is invalid: ${(error as Error).message}`);
    return undefined;
  }
}

function versIssues(rule: UnknownRecord, problem: Problem, purlType: string | undefined): void {
  if (!isNonEmptyString(rule.vers)) {
    problem("vers is required");
    return;
  }
  try {
    const range = parseVers(rule.vers);
    versionScheme(range.scheme);
    validateVersVersions(range);
    const allowed = purlType ? SCHEMES_BY_PURL_TYPE[purlType] : undefined;
    if (allowed && !allowed.includes(range.scheme)) {
      problem(`vers scheme "${range.scheme}" does not fit purl type "${purlType}" (use ${allowed.join(" or ")})`);
    }
  } catch (error) {
    problem(`vers is invalid: ${(error as Error).message}`);
  }
}

function sourceIssues(source: unknown, sourceIndex: number, problem: Problem): void {
  if (!isRecord(source) || !isNonEmptyString(source.title)) problem(`sources[${sourceIndex}].title is required`);
  if (!isRecord(source) || !isNonEmptyString(source.url) || !/^https:\/\/\S+$/.test(source.url)) {
    problem(`sources[${sourceIndex}].url must be an https URL`);
  }
  if (!isRecord(source) || source.accessedAt === undefined) {
    problem(`sources[${sourceIndex}].accessedAt is required (YYYY-MM-DD)`);
  } else if (!isIsoDate(source.accessedAt)) {
    problem(`sources[${sourceIndex}].accessedAt must be a valid date (YYYY-MM-DD)`);
  }
  if (isRecord(source) && source.archiveUrl !== undefined) {
    if (!isNonEmptyString(source.archiveUrl) || !/^https:\/\/\S+$/.test(source.archiveUrl)) {
      problem(`sources[${sourceIndex}].archiveUrl must be an https URL`);
    }
  }
  if (isRecord(source) && source.archivedAt !== undefined) {
    if (!isIsoDate(source.archivedAt)) {
      problem(`sources[${sourceIndex}].archivedAt must be a valid date (YYYY-MM-DD)`);
    }
  }
  if (isRecord(source) && source.pointer !== undefined) {
    if (!isNonEmptyString(source.pointer) || !source.pointer.startsWith("/")) {
      problem(`sources[${sourceIndex}].pointer must be a JSON pointer starting with "/"`);
    }
  }
}

function runtimeIssues(row: unknown, purl: unknown, problem: Problem) {
  if (
    !isRecord(row) ||
    row.purl !== purl ||
    !isNonEmptyString(row.latest) ||
    !isNonEmptyString(row.runtime) ||
    Object.keys(row).some(
      (key) => !["purl", "runtime", "latest", "constraint", "history", "source", "lines"].includes(key),
    )
  )
    return problem("invalid runtime observation");
  const source = (s: unknown) =>
    isRecord(s) &&
    Object.keys(s).every((k) => k === "url" || k === "accessedAt") &&
    isIsoDate(s.accessedAt) &&
    typeof s.url === "string" &&
    /^https:\/\/\S+$/.test(s.url);
  if (!source(row.source)) problem("invalid registry source");
  if (row.constraint !== undefined && !isNonEmptyString(row.constraint)) problem("invalid constraint");
  if (row.lines === undefined && row.history === undefined) return;
  if (!row.constraint || !source(row.history) || !Array.isArray(row.lines) || !row.lines.length)
    return problem("runtime evidence needs constraint, history and lines");
  for (const line of row.lines) {
    if (
      !isRecord(line) ||
      !isNonEmptyString(line.version) ||
      !isNonEmptyString(line.ruleId) ||
      !isIsoDate(line.deadline) ||
      !source(line.source) ||
      !isNonEmptyString(line.vers) ||
      Object.keys(line).some((k) => !["version", "ruleId", "deadline", "source", "vers"].includes(k))
    ) {
      problem("invalid runtime line");
      continue;
    }
    try {
      if (!versContains(parseVers(line.vers), line.version)) problem("runtime version outside line");
    } catch {
      problem("invalid runtime range");
    }
  }
}

function unmaintainedIssues(value: unknown, problem: Problem): void {
  if (!Array.isArray(value) || value.length === 0) {
    problem("unmaintained evidence must be a nonempty array");
    return;
  }
  for (const item of value) {
    if (!isRecord(item)) {
      problem("unmaintained evidence must be an object");
      continue;
    }
    const { kind, confidence, source, observedAt, lastPublishedAt, thresholdDays } = item;
    const inactivity = kind === "publication-inactive";
    const keys = ["kind", "confidence", "source", "observedAt"];
    if (inactivity) keys.push("lastPublishedAt", "thresholdDays");
    if (Object.keys(item).some((key) => !keys.includes(key))) problem("unknown unmaintained evidence field");
    if (!inactivity && kind !== "repository-archived" && kind !== "registry-abandoned") {
      problem("unknown unmaintained evidence kind");
    }
    if (confidence !== (inactivity ? "low" : "confirmed")) problem("invalid unmaintained evidence confidence");
    sourceIssues(source, 0, (message) => problem(`unmaintained evidence: ${message}`));
    if (
      !isIsoDate(observedAt) ||
      !isRecord(source) ||
      !isIsoDate(source.accessedAt) ||
      observedAt > source.accessedAt
    ) {
      problem("unmaintained evidence needs an observation day no later than source access");
    }
    if (
      inactivity &&
      (!isIsoDate(observedAt) ||
        !isIsoDate(lastPublishedAt) ||
        typeof thresholdDays !== "number" ||
        !Number.isSafeInteger(thresholdDays) ||
        thresholdDays < 1 ||
        publicationAge(lastPublishedAt, observedAt) < thresholdDays)
    )
      problem("inactivity must reach its publication threshold on the observation day");
  }
}

function sourcesIssues(rule: UnknownRecord, problem: Problem): void {
  if (!Array.isArray(rule.sources) || rule.sources.length === 0) {
    problem("sources must list at least one authoritative source");
    return;
  }
  rule.sources.forEach((source, sourceIndex) => sourceIssues(source, sourceIndex, problem));
}

function provenanceIssues(rule: UnknownRecord, problem: Problem): void {
  if (!isRecord(rule.provenance)) {
    problem("provenance is required");
    return;
  }
  const { observedAt, reviewedAt, reviewer, method, reviewers, importer, importerVersion, checks } = rule.provenance;
  if (observedAt === undefined) problem("provenance.observedAt is required");
  else if (!isIsoDate(observedAt)) problem("provenance.observedAt must be a valid date (YYYY-MM-DD)");
  if (reviewedAt === undefined) problem("provenance.reviewedAt is required");
  else if (!isIsoDate(reviewedAt)) problem("provenance.reviewedAt must be a valid date (YYYY-MM-DD)");
  if (isIsoDate(observedAt) && isIsoDate(reviewedAt) && dayNumber(reviewedAt) < dayNumber(observedAt)) {
    problem("provenance.reviewedAt must not be earlier than provenance.observedAt");
  }
  if (!isNonEmptyString(reviewer)) problem("provenance.reviewer is required");
  if (method === undefined) {
    problem("provenance.method is required");
  } else if (typeof method !== "string" || !(provenanceMethods as readonly string[]).includes(method)) {
    problem("provenance.method must be one of manual, imported, or upstream");
  }
  if (reviewers !== undefined) {
    if (!Array.isArray(reviewers) || reviewers.length === 0 || !reviewers.every(isNonEmptyString)) {
      problem("provenance.reviewers must be a non-empty list of non-empty strings");
    }
  }
  if (importer !== undefined && !isNonEmptyString(importer)) problem("provenance.importer must be a non-empty string");
  if (importerVersion !== undefined && !isNonEmptyString(importerVersion)) {
    problem("provenance.importerVersion must be a non-empty string");
  }
  if (checks !== undefined && (!Array.isArray(checks) || !checks.every(validCheck))) {
    problem("provenance.checks must be a list of supported checks with a valid result, day and versioned tool");
  }
}

function validCheck(value: unknown): boolean {
  return (
    isRecord(value) &&
    (provenanceCheckNames as readonly unknown[]).includes(value.check) &&
    (provenanceCheckResults as readonly unknown[]).includes(value.result) &&
    isIsoDate(value.at) &&
    typeof value.tool === "string" &&
    checkTool.test(value.tool) &&
    Object.keys(value).length === 4
  );
}

function evidenceAbsenceIssues(rule: UnknownRecord, problem: Problem): void {
  const { singleSource, noDeadline, noSuccessor } = rule;
  if (
    singleSource !== undefined &&
    (!isRecord(singleSource) ||
      !["sole-publisher", "second-source-unavailable"].includes(singleSource.reason as string) ||
      !isNonEmptyString(singleSource.note) ||
      Object.keys(singleSource).length !== 2)
  ) {
    problem("singleSource must contain a supported reason and a non-empty note");
  }
  if (noDeadline !== undefined) {
    if (
      !isRecord(noDeadline) ||
      !["vendor-states-no-date", "vendor-gives-no-date"].includes(noDeadline.reason as string) ||
      !isIsoDate(noDeadline.checkedAt) ||
      Object.keys(noDeadline).length !== 3 ||
      !citesSource(rule, noDeadline.source)
    ) {
      problem("noDeadline must contain a supported reason, a cited source URL and a valid checkedAt day");
    }
    if (rule.deadline !== undefined) problem("noDeadline cannot appear with deadline");
  }
  if (noSuccessor !== undefined) {
    if (
      !isRecord(noSuccessor) ||
      !["vendor-names-none", "removed-without-replacement"].includes(noSuccessor.reason as string) ||
      Object.keys(noSuccessor).length !== 2 ||
      !citesSource(rule, noSuccessor.source)
    ) {
      problem("noSuccessor must contain a supported reason and a cited source URL");
    }
    if (rule.replacements !== undefined) problem("noSuccessor cannot appear with replacements");
  }
}

function citesSource(rule: UnknownRecord, url: unknown): boolean {
  return (
    typeof url === "string" &&
    Array.isArray(rule.sources) &&
    rule.sources.some((source: unknown) => isRecord(source) && source.url === url)
  );
}

function confidenceIssues(rule: UnknownRecord, problem: Problem): void {
  if (rule.confidence !== undefined) {
    if (rule.confidence !== "confirmed" && rule.confidence !== "likely" && rule.confidence !== "tentative") {
      problem('confidence must be one of "confirmed", "likely", "tentative"');
    }
  }
  if (rule.confidenceNote !== undefined && !isNonEmptyString(rule.confidenceNote)) {
    problem("confidenceNote must be a non-empty string");
  }
  if (rule.confidence === "tentative" && !isNonEmptyString(rule.confidenceNote)) {
    problem("confidenceNote is required when confidence is tentative");
  }
  if (rule.confidence === "confirmed") {
    const prov = isRecord(rule.provenance) ? rule.provenance : undefined;
    if (!prov || !isIsoDate(prov.reviewedAt)) {
      problem("confirmed confidence requires a valid reviewedAt date in provenance");
    }
  }
}

function replacementsIssues(rule: UnknownRecord, problem: Problem): void {
  if (rule.replacements === undefined) return;
  if (!Array.isArray(rule.replacements)) {
    problem("replacements must be an array");
    return;
  }
  for (let i = 0; i < rule.replacements.length; i++) {
    const item = rule.replacements[i];
    if (!isRecord(item)) {
      problem(`replacements[${i}] must be an object`);
      continue;
    }
    if (!isNonEmptyString(item.purl)) {
      problem(`replacements[${i}].purl is required`);
    } else {
      try {
        parsePurl(item.purl);
      } catch (err) {
        problem(`replacements[${i}].purl is invalid: ${(err as Error).message}`);
      }
    }
    if (!isNonEmptyString(item.name)) {
      problem(`replacements[${i}].name is required`);
    }
    if (!isNonEmptyString(item.kind) || !REPLACEMENT_KINDS.has(item.kind)) {
      problem(`replacements[${i}].kind must be one of "successor", "alternative", "upgrade"`);
    }
    if (item.vers !== undefined) {
      if (!isNonEmptyString(item.vers)) {
        problem(`replacements[${i}].vers must be a non-empty string`);
      } else {
        try {
          parseVers(item.vers);
        } catch (err) {
          problem(`replacements[${i}].vers is invalid: ${(err as Error).message}`);
        }
      }
    }
    if (item.note !== undefined && !isNonEmptyString(item.note)) {
      problem(`replacements[${i}].note must be a non-empty string`);
    }
    for (const key of Object.keys(item)) {
      if (!["purl", "vers", "name", "kind", "note"].includes(key)) {
        problem(`replacements[${i}] has unknown field "${key}"`);
      }
    }
  }
}

function ruleIssues(rule: unknown, index: number, ecosystem: string | undefined): string[] {
  if (!isRecord(rule)) return [`rules[${index}]: must be an object`];
  const name = isNonEmptyString(rule.id) ? `rule "${rule.id}"` : `rules[${index}]`;
  const issues: string[] = [];
  const problem: Problem = (message) => {
    issues.push(`${name}: ${message}`);
  };

  identityIssues(rule, problem, ecosystem);
  fieldKeyIssues(rule, problem);
  descriptionIssues(rule, problem);
  deadlineIssues(rule, problem);
  versIssues(rule, problem, purlIssues(rule, problem));
  sourcesIssues(rule, problem);
  if (rule.unmaintainedEvidence !== undefined) unmaintainedIssues(rule.unmaintainedEvidence, problem);
  if (rule.runtimeSupport !== undefined) runtimeIssues(rule.runtimeSupport, rule.purl, problem);
  provenanceIssues(rule, problem);
  evidenceAbsenceIssues(rule, problem);
  confidenceIssues(rule, problem);
  replacementsIssues(rule, problem);

  if (rule.migration !== undefined && !isMigrationGuidance(rule.migration)) {
    problem("migration is not valid migration guidance");
  }
  if (rule.usage !== undefined && (!Array.isArray(rule.usage) || !rule.usage.every(isUsageMatcher))) {
    problem("usage must be a list of valid usage matchers");
  }
  if (
    (rule.usageScope === "source" || (isRecord(rule["x-usage"]) && rule["x-usage"].scope === "source")) &&
    (!Array.isArray(rule.usage) || !rule.usage.length)
  ) {
    problem('x-usage.scope "source" requires a usage matcher');
  }
  return issues;
}

const SUPPORT_LAYERS = new Set(["upstream", "distribution", "managed-service", "commercial"]);
const SUPPORT_STATUSES = new Set(["supported", "unsupported", "end-of-life"]);
const SUPPORT_SCOPE_KEYS = new Set([
  "distribution",
  "release",
  "stream",
  "provider",
  "plan",
  "build",
  "repository",
  "architecture",
]);

function supportContextIssues(value: unknown, problem: Problem): void {
  if (!isRecord(value) || Object.keys(value).some((key) => key !== "claims" && key !== "fixes")) {
    problem("must contain claims and optional fixes");
    return;
  }
  const checkScope = (scope: unknown) => {
    if (scope === undefined) return;
    if (!isRecord(scope) || Object.keys(scope).some((key) => !SUPPORT_SCOPE_KEYS.has(key))) {
      problem("scope has unknown fields");
      return;
    }
    for (const [key, item] of Object.entries(scope)) {
      if (!isNonEmptyString(item)) problem(`scope.${key} must be a non-empty string`);
    }
  };
  const checkSources = (sources: unknown) => {
    if (!Array.isArray(sources) || sources.length === 0) {
      problem("sources must list at least one authoritative source");
      return;
    }
    sources.forEach((source, index) => sourceIssues(source, index, problem));
  };
  const checkConditions = (conditions: unknown) => {
    if (conditions !== undefined && (!Array.isArray(conditions) || !conditions.every(isNonEmptyString))) {
      problem("conditions must be a non-empty string list");
    }
  };
  if (!Array.isArray(value.claims) || value.claims.length === 0) {
    problem("claims must be a non-empty array");
    return;
  }
  const ids = new Set<string>();
  value.claims.forEach((claim, index) => {
    const label = isRecord(claim) && isNonEmptyString(claim.id) ? `claim "${claim.id}"` : `claims[${index}]`;
    const fail = (message: string) => problem(`${label}: ${message}`);
    if (!isRecord(claim)) return fail("must be an object");
    if (!isNonEmptyString(claim.id)) fail("id is required");
    else if (ids.has(claim.id)) fail("id is duplicated");
    else ids.add(claim.id);
    if (!SUPPORT_LAYERS.has(claim.layer as string)) fail("invalid layer");
    if (claim.status !== undefined ? !SUPPORT_STATUSES.has(claim.status as string) : true) fail("invalid status");
    const identity = isNonEmptyString(claim.purl)
      ? (() => {
          try {
            const parsed = parsePurl(claim.purl as string);
            const canonical = purlIdentity(parsed);
            if (canonical !== claim.purl) fail(`purl must be canonical and version-less (expected "${canonical}")`);
            return canonical;
          } catch (error) {
            fail(`purl is invalid: ${(error as Error).message}`);
            return undefined;
          }
        })()
      : (fail("purl is required"), undefined);
    if (!isNonEmptyString(claim.vers)) fail("vers is required");
    else {
      try {
        parseVers(claim.vers as string);
      } catch (error) {
        fail(`vers is invalid: ${(error as Error).message}`);
      }
    }
    if (identity) checkScope(claim.scope);
    if (claim.requiresEntitlement !== undefined && typeof claim.requiresEntitlement !== "boolean")
      fail("requiresEntitlement must be boolean");
    for (const key of ["effectiveFrom", "effectiveTo", "withdrawnOn"]) {
      if (claim[key] !== undefined && !isIsoDate(claim[key])) fail(`${key} must be a valid date`);
    }
    if (isIsoDate(claim.effectiveFrom) && isIsoDate(claim.effectiveTo) && claim.effectiveFrom > claim.effectiveTo)
      fail("effectiveFrom must not be after effectiveTo");
    checkConditions(claim.conditions);
    checkSources(claim.sources);
    const allowed = new Set([
      "id",
      "layer",
      "purl",
      "vers",
      "status",
      "scope",
      "requiresEntitlement",
      "effectiveFrom",
      "effectiveTo",
      "withdrawnOn",
      "conditions",
      "sources",
    ]);
    for (const key of Object.keys(claim)) if (!allowed.has(key)) fail(`unknown field "${key}"`);
  });
  if (value.fixes !== undefined) {
    if (!Array.isArray(value.fixes) || value.fixes.length === 0) {
      problem("fixes must be a non-empty array when present");
      return;
    }
    value.fixes.forEach((fix, index) => {
      const label = isRecord(fix) && isNonEmptyString(fix.id) ? `fix "${fix.id}"` : `fixes[${index}]`;
      const fail = (message: string) => problem(`${label}: ${message}`);
      if (!isRecord(fix)) return fail("must be an object");
      if (!isNonEmptyString(fix.id)) fail("id is required");
      else if (ids.has(fix.id)) fail("id is duplicated");
      else ids.add(fix.id);
      if (!["distribution", "managed-service", "commercial"].includes(fix.layer as string)) fail("invalid fix layer");
      if (!isNonEmptyString(fix.purl)) fail("purl is required");
      else {
        try {
          const parsed = parsePurl(fix.purl);
          const canonical = purlIdentity(parsed);
          if (canonical !== fix.purl) fail(`purl must be canonical and version-less (expected "${canonical}")`);
        } catch (error) {
          fail(`purl is invalid: ${(error as Error).message}`);
        }
      }
      if (!isNonEmptyString(fix.vers)) fail("vers is required");
      else {
        try {
          parseVers(fix.vers);
        } catch (error) {
          fail(`vers is invalid: ${(error as Error).message}`);
        }
      }
      if (!isNonEmptyString(fix.build)) fail("build is required");
      if (!isRecord(fix.advisory) || !isNonEmptyString(fix.advisory.id) || !isNonEmptyString(fix.advisory.url))
        fail("advisory with id and url is required");
      else if (!/^https:\/\/\S+$/.test(fix.advisory.url)) fail("advisory.url must be an https URL");
      checkScope(fix.scope);
      checkConditions(fix.conditions);
      checkSources(fix.sources);
      const allowed = new Set(["id", "layer", "purl", "vers", "build", "advisory", "scope", "conditions", "sources"]);
      for (const key of Object.keys(fix)) if (!allowed.has(key)) fail(`unknown field "${key}"`);
    });
  }
}

function supportStatementIssues(value: unknown, issues: string[]): void {
  if (!Array.isArray(value) || value.length === 0) {
    issues.push("supportStatements must be a nonempty array");
    return;
  }
  const seen = new Set<unknown>();
  for (const row of value) {
    const source = isRecord(row) ? row.source : undefined;
    if (
      !isRecord(row) ||
      Object.keys(row).some((key) => !["purl", "listed", "source"].includes(key)) ||
      !isRecord(source) ||
      typeof source.url !== "string" ||
      !source.url.startsWith("https://") ||
      typeof source.accessedAt !== "string" ||
      !isIsoDate(source.accessedAt)
    ) {
      issues.push("supportStatements must contain purl, optional listed, and an https source with accessedAt");
      continue;
    }
    const problem = (message: string) => issues.push(`supportStatements "${String(row.purl)}": ${message}`);
    purlIssues(row, problem);
    if (seen.has(row.purl)) problem("purl is duplicated");
    seen.add(row.purl);
    if (row.listed === undefined) continue;
    try {
      parseVers(String(row.listed));
    } catch {
      problem("listed is not a valid VERS range");
    }
  }
}

/** Lists every problem in a v2 registry, or an empty array when it is valid. Never throws. */
export function registryV2Issues(value: unknown): string[] {
  if (!isRecord(value)) return ["registry must be a JSON object"];
  const issues: string[] = [];
  if (value.schemaVersion !== REGISTRY_V2_SCHEMA_VERSION) {
    issues.push(
      `schemaVersion must be "${REGISTRY_V2_SCHEMA_VERSION}", found "${String(value.schemaVersion ?? "missing")}"`,
    );
  }
  const ecosystem = isNonEmptyString(value.ecosystem) && SLUG.test(value.ecosystem) ? value.ecosystem : undefined;
  if (!ecosystem) issues.push("ecosystem is required and must be a lowercase slug");

  if (value.freshness !== undefined) {
    const days = isRecord(value.freshness) ? value.freshness.maxReviewAgeDays : undefined;
    if (typeof days !== "number" || !Number.isInteger(days) || days < 1) {
      issues.push("freshness.maxReviewAgeDays must be a positive integer");
    }
  }
  for (const key of Object.keys(value)) {
    if (
      ![
        "schemaVersion",
        "ecosystem",
        "freshness",
        "rules",
        "unmaintained",
        "runtimeSupport",
        "supportContext",
        "supportStatements",
      ].includes(key)
    )
      issues.push(`unknown field "${key}"`);
  }

  if (value.runtimeSupport !== undefined) {
    if (!Array.isArray(value.runtimeSupport) || !value.runtimeSupport.length)
      issues.push("runtimeSupport must be a nonempty array");
    else {
      const seen = new Set();
      for (const row of value.runtimeSupport) {
        const problem = (message: string) => issues.push("runtimeSupport: " + message);
        if (!isRecord(row)) {
          problem("invalid record");
          continue;
        }
        purlIssues(row, problem);
        if (seen.has(row.purl)) problem("duplicate package");
        seen.add(row.purl);
        runtimeIssues(row, row.purl, problem);
      }
    }
  }
  if (value.unmaintained !== undefined) {
    if (!Array.isArray(value.unmaintained) || value.unmaintained.length === 0) {
      issues.push("unmaintained must be a nonempty array");
    } else {
      const identities = new Set<unknown>();
      for (const row of value.unmaintained) {
        if (!isRecord(row) || Object.keys(row).some((key) => key !== "purl" && key !== "evidence")) {
          issues.push("unmaintained must contain purl and evidence records");
          continue;
        }
        const problem = (message: string) => issues.push(`unmaintained "${String(row.purl)}": ${message}`);
        purlIssues(row, problem);
        if (identities.has(row.purl)) problem("purl is duplicated");
        identities.add(row.purl);
        unmaintainedIssues(row.evidence, problem);
      }
    }
  }

  if (value.supportStatements !== undefined) supportStatementIssues(value.supportStatements, issues);
  if (value.supportContext !== undefined) {
    supportContextIssues(value.supportContext, (message) => issues.push(`supportContext: ${message}`));
  }
  if (!Array.isArray(value.rules)) {
    issues.push("rules must be an array");
    return issues;
  }
  const seen = new Set<string>();
  value.rules.forEach((rule, index) => {
    issues.push(...ruleIssues(rule, index, ecosystem));
    const id = isRecord(rule) ? rule.id : undefined;
    if (isNonEmptyString(id)) {
      if (seen.has(id)) issues.push(`rule "${id}": id is duplicated`);
      seen.add(id);
    }
  });
  return issues;
}

const validatedRegistries = new WeakMap<object, RegistryV2>();
let stringRegistryCache = new Map<string, RegistryV2>();

/** Clears cached parsed and validated registries. */
export function clearRegistryCache(): void {
  stringRegistryCache.clear();
}

/**
 * Validates a v2 registry and throws one error that lists every problem found.
 * Reuses previously validated results across repeated calls for the same object or string.
 */
export function validateRegistryV2(value: unknown): RegistryV2 {
  if (typeof value === "string") {
    const cached = stringRegistryCache.get(value);
    if (cached !== undefined) return cached;
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new RegistryValidationError("Invalid registry: not valid JSON");
    }
    const validated = validateRegistryV2(parsed);
    stringRegistryCache.set(value, validated);
    return validated;
  }
  if (typeof value === "object" && value !== null) {
    const cached = validatedRegistries.get(value);
    if (cached !== undefined) return cached;
  }
  const issues = registryV2Issues(value);
  if (issues.length > 0) {
    const shown = issues.slice(0, 20).map((issue) => `- ${issue}`);
    if (issues.length > 20) shown.push(`- … and ${issues.length - 20} more`);
    throw new RegistryValidationError(
      `Invalid registry (${issues.length} problem${issues.length === 1 ? "" : "s"}):\n${shown.join("\n")}`,
    );
  }
  const registry = value as RegistryV2;
  if (typeof value === "object" && value !== null) {
    validatedRegistries.set(value, registry);
  }
  return registry;
}

/**
 * Rules whose last review is older than the registry's review window.
 * Scans never call this; maintainer tooling and scheduled checks do, so scans stay deterministic.
 */
export function staleRules(registry: RegistryV2, now: Date): StaleRule[] {
  const maxReviewAgeDays = registry.freshness?.maxReviewAgeDays ?? DEFAULT_MAX_REVIEW_AGE_DAYS;
  const today = Math.floor(now.getTime() / 86_400_000);
  return registry.rules
    .map((rule) => ({
      ruleId: rule.id,
      reviewedAt: rule.provenance.reviewedAt,
      ageDays: today - dayNumber(rule.provenance.reviewedAt),
      maxReviewAgeDays,
    }))
    .filter((entry) => entry.ageDays > maxReviewAgeDays);
}

const V2_ONLY_FIELDS = new Set([
  "releaseLineDeadlines",
  "endOfLifeMonth",
  "estimated",
  "usageScope",
  "calendarSequence",
  "purl",
  "vers",
  "event",
  "provenance",
  "unmaintainedEvidence",
  "runtimeSupport",
  "consequences",
]);

/**
 * A v2 rule seen through the shape detectors already consume: v2-only identity and provenance
 * fields are dropped, and the `x-<ecosystem>` hints are merged in. A rule migrated from v1 therefore
 * looks exactly like it did before, which keeps scan output unchanged.
 */
export function legacyRule(rule: RegistryV2Rule): Record<string, unknown> {
  const view: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rule)) {
    if (V2_ONLY_FIELDS.has(key) || EXTENSION.test(key)) continue;
    view[key] = value;
  }
  const hintKey = `x-${rule.ecosystem}`;
  const hints = isExtensionKey(hintKey) ? rule[hintKey] : undefined;
  if (isRecord(hints)) Object.assign(view, hints);
  if (["npm", "dart", "github-actions"].includes(rule.ecosystem)) {
    const { type, namespace, name } = parsePurl(rule.purl);
    const identity = namespace ? namespace + "/" + name : name;
    if ((rule.ecosystem === "npm" && type === "npm") || (rule.ecosystem === "dart" && type === "pub"))
      view.package = identity;
    if (rule.ecosystem === "github-actions" && type === "github") view.action = identity;
  }
  return view;
}

/**
 * Loads a registry file that is either the detector's own v1 format or the shared v2 format.
 * Both produce the detector's rule type, so a registry can move to v2 without changing the detector.
 */
export function loadRegistryRules<Rule>(value: unknown, definition: RegistryDefinition<Rule>): Registry<Rule> {
  if (isRecord(value) && value.schemaVersion === REGISTRY_V2_SCHEMA_VERSION) {
    const registry = validateRegistryV2(value);
    const rules = registry.rules.map((rule) => {
      const view = legacyRule(rule);
      if (!definition.isRule(view)) {
        throw new RegistryValidationError(
          `Invalid registry rule "${rule.id}": it does not have the fields this detector reads. Check its "x-${rule.ecosystem}" hints.`,
        );
      }
      return view;
    });
    return { schemaVersion: REGISTRY_V2_SCHEMA_VERSION, rules };
  }
  if (isRecord(value) && value.schemaVersion !== definition.schemaVersion && value.schemaVersion !== undefined) {
    throw new RegistryValidationError(
      `Unsupported registry schema: ${String(value.schemaVersion)}; expected ${definition.schemaVersion} or ${REGISTRY_V2_SCHEMA_VERSION}.`,
    );
  }
  return validateRegistry(value, definition);
}

/**
 * Symbol-level rules (a `usage` entry of kind `symbol`) are read by parser-backed usage analysis. They carry no
 * `major` or package hint, so a detector's rule readers would reject them; detectors read the registry through this function to leave them out.
 */
export function withoutSymbolRules(data: unknown): unknown {
  if (typeof data !== "object" || data === null || !("rules" in data) || !Array.isArray(data.rules)) return data;
  const isSymbolRule = (rule: unknown): boolean =>
    typeof rule === "object" &&
    rule !== null &&
    "usage" in rule &&
    Array.isArray(rule.usage) &&
    rule.usage.some(
      (matcher: unknown) =>
        typeof matcher === "object" && matcher !== null && "kind" in matcher && matcher.kind === "symbol",
    );
  return {
    ...data,
    rules: data.rules.filter((rule: unknown) => !isSymbolRule(rule)),
  };
}
