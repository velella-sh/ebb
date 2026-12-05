import { CONFIDENCE_LEVELS, isOfficialSource, type RuleConfidence } from "../../src/confidence.js";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import type { RuleLintIssue } from "../../src/rule-lint.js";

type ConfidenceEvidence = {
  sources?: unknown;
  provenance?: unknown;
  deadline?: unknown;
  noDeadline?: unknown;
  singleSource?: unknown;
};

const missingOfficialSource = "no official source is cited";
const missingDateEvidence = "no passing date check, source pointer, or recorded absence of a deadline";
const missingHumanReview = "no human reviewer is recorded";
const missingIndependentEvidence = "no second official document or sole-publisher explanation is recorded";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Official-document identity for comparing cited evidence. Same-page variants count once. */
export function officialDocument(url: unknown): string | undefined {
  if (typeof url !== "string" || !isOfficialSource(url)) return undefined;
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) return undefined;
  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

function humanReview(provenance: Record<string, unknown>): boolean {
  if (!isIsoDate(provenance.reviewedAt) || !Array.isArray(provenance.reviewers)) return false;
  return provenance.reviewers.some(
    (reviewer) =>
      typeof reviewer === "string" &&
      /^[a-z\d][a-z\d-]*$/i.test(reviewer) &&
      !/(?:^|-)agent(?:-|$)|(?:^|-)bot(?:-|$)|^(?:unreviewed|dependabot|copilot)$/i.test(reviewer),
  );
}

function statedDate(
  rule: ConfidenceEvidence,
  sources: Record<string, unknown>[],
  documents: ReadonlySet<string>,
  provenance: Record<string, unknown>,
): boolean {
  if (rule.deadline === undefined) {
    const absence = rule.noDeadline;
    if (!isRecord(absence)) return false;
    const source = officialDocument(absence.source);
    return (
      (absence.reason === "vendor-states-no-date" || absence.reason === "vendor-gives-no-date") &&
      source !== undefined &&
      documents.has(source) &&
      isIsoDate(absence.checkedAt)
    );
  }
  if (!isIsoDate(rule.deadline)) return false;
  const checks = Array.isArray(provenance.checks) ? provenance.checks : [];
  const dateChecks = checks.filter(
    (check): check is Record<string, unknown> =>
      isRecord(check) && check.check === "date-on-source" && isIsoDate(check.at),
  );
  const latest = dateChecks
    .map((check) => check.at as string)
    .sort()
    .at(-1);
  const latestResults = dateChecks.filter((check) => check.at === latest);
  // A recorded negative result supersedes a locator until a reviewer rechecks it.
  if (latestResults.some((check) => check.result === "fail")) return false;
  return (
    latestResults.some((check) => check.result === "pass") ||
    sources.some(
      (source) =>
        officialDocument(source.url) !== undefined &&
        typeof source.pointer === "string" &&
        /^\/(?:[^~]|~[01])*$/.test(source.pointer),
    )
  );
}

/** Highest explicit confidence supported by the evidence recorded on a rule. */
export function allowedConfidence(rule: ConfidenceEvidence): { level: RuleConfidence; missing: string[] } {
  const sources = Array.isArray(rule.sources) ? rule.sources.filter(isRecord) : [];
  const documents = new Set(sources.flatMap(({ url }) => officialDocument(url) ?? []));
  if (documents.size === 0) return { level: "tentative", missing: [missingOfficialSource] };

  const provenance = isRecord(rule.provenance) ? rule.provenance : {};
  const singleSource = rule.singleSource;
  const hasRecordedException =
    documents.size === 1 &&
    isRecord(singleSource) &&
    singleSource.reason === "sole-publisher" &&
    hasText(singleSource.note);
  const missing = [
    ...(statedDate(rule, sources, documents, provenance) ? [] : [missingDateEvidence]),
    ...(humanReview(provenance) ? [] : [missingHumanReview]),
    ...(documents.size >= 2 || hasRecordedException ? [] : [missingIndependentEvidence]),
  ];
  return { level: missing.length === 0 ? "confirmed" : "likely", missing };
}

export function confidenceIssues(
  file: string,
  rule: ConfidenceEvidence & Pick<RegistryV2Rule, "id"> & { confidence?: unknown; confidenceNote?: unknown },
  requireExplicit: boolean,
): RuleLintIssue[] {
  const issue = (message: string, hint: string): RuleLintIssue => ({ file, ruleId: rule.id, line: 1, message, hint });
  const explicit = rule.confidence;
  if (explicit === undefined) {
    return requireExplicit
      ? [issue("Explicit confidence is required", "Run confidence-assign to propose a level.")]
      : [];
  }
  if (explicit !== "confirmed" && explicit !== "likely" && explicit !== "tentative") return [];
  const { level, missing } = allowedConfidence(rule);
  const issues: RuleLintIssue[] = [];
  if (CONFIDENCE_LEVELS.indexOf(explicit) < CONFIDENCE_LEVELS.indexOf(level)) {
    issues.push(
      issue(`Confidence ${explicit} exceeds ${level}: ${missing.join(", ")}`, "Record evidence or lower confidence."),
    );
  }
  if (explicit !== "confirmed" && !hasText(rule.confidenceNote)) {
    issues.push(
      issue(`Confidence ${explicit} needs a written confidenceNote`, "Explain the limits of the recorded evidence."),
    );
  }
  return issues;
}

// The rule-check runner provides the prior rule when checking a change or an existing rule in --all.
export default function checkConfidence(change: {
  file: string;
  rule: Record<string, unknown> & { id: string };
  before: unknown;
}): { issues: RuleLintIssue[] } {
  return { issues: confidenceIssues(change.file, change.rule, change.before === undefined) };
}
