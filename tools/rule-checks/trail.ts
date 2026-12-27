import { isDeepStrictEqual } from "node:util";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import type { RuleLintIssue } from "../../src/rule-lint.js";
import { canonicalByLegacy } from "../importers/canonical.js";
import { previousGateVersions } from "../../src/evidence-gates.js";
import { replayProblems } from "../safety/release-replay.js";
import { authorityTool, gateVersion } from "./gates.js";
import type { RuleChange, RuleCheck } from "./index.js";
import type { GateRun } from "./machine/run.js";

function report(file: string, ruleId: string, message: string): RuleLintIssue {
  return { file, ruleId, line: 1, message, hint: "Record evidence and run tools/review-trail before committing." };
}

export function isMachineTool(tool: string): boolean {
  return tool.startsWith("ebb-gates@") || tool.startsWith("ebb-gates-authority@");
}

const isEarlierGate = (tool: string | undefined) => previousGateVersions.some((version) => version === tool);

/** True when the recorded run comes from an earlier check set only. */
export function hasEarlierTrail(rule: RegistryV2Rule): boolean {
  const checks = rule.provenance?.checks ?? [];
  return !checks.some(({ tool }) => tool === gateVersion) && checks.some(({ tool }) => isEarlierGate(tool));
}

// A release spans many check-set versions. A rule reviewed under an earlier one keeps that review
// when today's gates do not regress on it. A new rule also has to pass every current gate.
function earlierTrailIssues({ file, before }: RuleChange, rule: RegistryV2Rule, evaluated: readonly GateRun[]) {
  const { reviewer, checks = [] } = rule.provenance;
  if (!before && !checks.some(({ tool }) => tool === reviewer && isEarlierGate(tool)))
    return [report(file, rule.id, `A new rule needs a review by ${gateVersion} or an earlier gate version`)];
  return replayProblems(rule, before !== undefined, [...evaluated]).map((check) =>
    report(
      file,
      rule.id,
      `${check}: ${evaluated.find(({ entry }) => entry.check === check)?.reason ?? "regressed since its review"}`,
    ),
  );
}

function withoutChecks(rule: RegistryV2Rule) {
  const { checks: _checks, ...provenance } = rule.provenance;
  return { ...rule, provenance };
}

// Moving a rule to its canonical identity keeps the evidence it was reviewed on.
function withCanonicalIdentity(rule: RegistryV2Rule): RegistryV2Rule {
  const canonical = canonicalByLegacy();
  const visit = (value: unknown, key?: string): unknown => {
    if (Array.isArray(value)) return value.map((item) => visit(item));
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, visit(item, name)]));
    return key === "purl" && typeof value === "string" ? (canonical.get(value) ?? value) : value;
  };
  return visit(rule) as RegistryV2Rule;
}

function withoutVerification(rule: RegistryV2Rule) {
  const { confidence: _confidence, ...rest } = withoutChecks(withCanonicalIdentity(rule));
  const { reviewer: _reviewer, reviewedAt: _reviewedAt, ...provenance } = rest.provenance;
  return { ...rest, provenance };
}

// Migration guidance is outside the claim (docs/RULES.md), so editing it keeps the existing verification.
function claim(rule: RegistryV2Rule) {
  const { migration: _migration, ...rest } = withoutChecks(rule);
  return rest;
}

export function isAuxiliaryReviewChange(before: RuleChange["before"], rule: RegistryV2Rule): boolean {
  const prior = before as unknown as RegistryV2Rule | undefined;
  if (!prior || !isDeepStrictEqual(claim(prior), claim(rule))) return false;
  const entries = (value: RegistryV2Rule) => (value.provenance.checks ?? []).filter(({ tool }) => isMachineTool(tool));
  return isDeepStrictEqual(entries(prior), entries(rule));
}

export function gateTrailIssues(
  change: RuleChange,
  rule: RegistryV2Rule,
  evaluated: readonly GateRun[],
): RuleLintIssue[] {
  const { file, before } = change;
  if (change.release && hasEarlierTrail(rule)) return earlierTrailIssues(change, rule, evaluated);
  const issues: RuleLintIssue[] = [];
  const { reviewer, reviewedAt, checks = [] } = rule.provenance;
  const entries = evaluated.map(({ entry }) => entry);
  const recorded = checks.filter(({ tool }) => tool === gateVersion || tool === authorityTool);
  const prior = before as unknown as RegistryV2Rule | undefined;
  const metadataOnly = prior && isDeepStrictEqual(withoutVerification(prior), withoutVerification(rule));
  if (!isDeepStrictEqual(recorded, entries)) {
    issues.push(report(file, rule.id, `Recorded results differ from ${gateVersion} on the checked-in evidence`));
  }
  const required = evaluated.filter(({ entry }) => entry.tool === gateVersion);
  const blocked = required.filter(({ entry }) => entry.result !== "pass");
  // A replay of unchanged historical evidence can record failures without renewing verification.
  if (
    blocked.length &&
    metadataOnly &&
    reviewer === prior.provenance.reviewer &&
    reviewedAt === prior.provenance.reviewedAt &&
    (rule.confidence === prior.confidence || rule.confidence === "tentative")
  )
    return issues;
  if (
    reviewer !== gateVersion ||
    entries.some(({ at }) => at !== reviewedAt) ||
    (!metadataOnly && rule.sources.some(({ accessedAt }) => accessedAt !== reviewedAt))
  ) {
    issues.push(report(file, rule.id, `Rule needs reviewer ${gateVersion} and matching verification and check dates`));
  }
  for (const { entry, reason } of blocked) issues.push(report(file, rule.id, `${entry.check}: ${reason}`));
  return issues;
}

const trail: RuleCheck = ({ file, rule, before, release }) => {
  if (before || (release && hasEarlierTrail(rule as unknown as RegistryV2Rule))) return {};
  const provenance = rule.provenance as RegistryV2Rule["provenance"] | undefined;
  if (
    !provenance ||
    provenance.reviewer !== gateVersion ||
    !isIsoDate(provenance.reviewedAt) ||
    !provenance.checks?.some(({ tool }) => tool === gateVersion)
  ) {
    return { issues: [report(file, rule.id, `A new rule needs a review by ${gateVersion}`)] };
  }
  return {};
};

export default trail;
