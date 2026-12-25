import type { GateEvidence } from "../rule-checks/machine/recording.js";
import { join } from "node:path";
import { isMap, isSeq, parseDocument } from "yaml";
import { isCalendarSequence, type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import type { SupportContextClaim, SupportContextData } from "../../src/support-context.js";
import { loadRegistries } from "../sources/check-sources.js";
import { previousGateVersions } from "../../src/evidence-gates.js";
import { gateConfidence } from "../../src/confidence.js";
import { recordMachineTrail } from "../rule-checks/machine/backfill.js";
import { gateVersion, requiredGates } from "../rule-checks/gates.js";
import { machineGates } from "../rule-checks/machine/run.js";
import { canonicalRule } from "./canonical.js";
import { overlayDraft } from "./diff.js";
import { retainedRule } from "./overlap-policy.js";
import type { DraftRegistry } from "./types.js";

export function passingPromotionTrail(rule: RegistryV2Rule): boolean {
  const { reviewer, reviewedAt, checks = [] } = rule.provenance;
  const entries = checks.filter(({ tool }) => tool === reviewer);
  const required = requiredGates("registry-flag", rule);
  // The audit can lower current confidence after a successful promotion.
  // Validate the original machine run independently of that later observation.
  const audited =
    rule.confidence === "tentative" &&
    checks.some(
      (c) => c.tool === "ebb-precision@1" && c.check === "claim-on-source" && c.result === "fail" && c.at >= reviewedAt,
    );
  const level = gateConfidence(
    audited
      ? { ...rule, provenance: { ...rule.provenance, checks: checks.filter((c) => c.tool !== "ebb-precision@1") } }
      : rule,
  );
  return (
    [gateVersion, ...previousGateVersions].some((version) => reviewer === version) &&
    (level === "confirmed" || level === "likely") &&
    (audited || rule.confidence === level) &&
    entries.length === required.length &&
    entries.every(({ result, at, check }, index) => result === "pass" && at === reviewedAt && check === required[index])
  );
}

/** Render promoted rules and support claims without reformatting their unchanged neighbors. */
export function renderPromotion(original: string, registry: RegistryV2, promoted: readonly string[]): string {
  if (!promoted.length) return original;
  const ids = new Set(promoted);
  const replacements = new Map(registry.rules.filter(({ id }) => ids.has(id)).map((rule) => [rule.id, rule]));
  const claimReplacements = new Map(
    (registry.supportContext?.claims ?? []).filter(({ id }) => ids.has(id)).map((claim) => [claim.id, claim]),
  );
  const document = parseDocument(original);
  const rules = document.get("rules", true);
  if (!isSeq(rules) || !rules.range) throw new Error("Missing registry rules array.");

  const format = (rule: RegistryV2Rule) => JSON.stringify(rule, null, 2).replaceAll("\n", "\n    ");
  const formatClaim = (claim: SupportContextClaim) => JSON.stringify(claim, null, 2).replaceAll("\n", "\n      ");
  const edits: { start: number; end: number; text: string }[] = [];
  let insertAt = rules.range[0] + 1;
  for (const item of rules.items) {
    if (!isMap(item) || !item.range) throw new Error("Expected an object in the registry rules array.");
    const [start, end] = item.range;
    insertAt = end;
    const id = item.get("id");
    if (typeof id !== "string") throw new Error("Missing registry rule ID.");
    const replacement = replacements.get(id);
    if (!replacement) continue;
    edits.push({ start, end, text: format(replacement) });
    replacements.delete(id);
  }

  if (replacements.size) {
    const added = [...replacements.values()].map((rule) => `    ${format(rule)}`).join(",\n");
    const text = rules.items.length ? `,\n${added}` : `\n${added}\n  `;
    edits.push({ start: insertAt, end: insertAt, text });
  }
  if (claimReplacements.size) {
    const supportContext = document.get("supportContext", true);
    const claims = isMap(supportContext) ? supportContext.get("claims", true) : undefined;
    if (!isSeq(claims) || !claims.range) throw new Error("Missing supportContext claims array.");
    let claimInsertAt = claims.range[0] + 1;
    for (const item of claims.items) {
      if (!isMap(item) || !item.range) throw new Error("Expected an object in the supportContext claims array.");
      const [start, end] = item.range;
      claimInsertAt = end;
      const id = item.get("id");
      if (typeof id !== "string") throw new Error("Missing support context claim ID.");
      const replacement = claimReplacements.get(id);
      if (!replacement) continue;
      edits.push({ start, end, text: formatClaim(replacement) });
      claimReplacements.delete(id);
    }
    if (claimReplacements.size) {
      const added = [...claimReplacements.values()].map((claim) => `      ${formatClaim(claim)}`).join(",\n");
      const text = claims.items.length ? `,\n${added}` : `\n${added}\n    `;
      edits.push({ start: claimInsertAt, end: claimInsertAt, text });
    }
  }
  for (const { start, end, text } of edits.reverse()) {
    original = original.slice(0, start) + text + original.slice(end);
  }
  return original;
}

function mergedSupportContext(
  current: SupportContextData | undefined,
  replacements: ReadonlyMap<string, SupportContextClaim>,
): SupportContextData | undefined {
  if (!replacements.size) return current;
  const existing = current?.claims ?? [];
  const known = new Set(existing.map(({ id }) => id));
  const claims = existing.map((claim) => replacements.get(claim.id) ?? claim);
  claims.push(
    ...[...replacements.values()]
      .filter(({ id }) => !known.has(id))
      .sort((left, right) => left.id.localeCompare(right.id)),
  );
  return { ...current, claims };
}

// Maintainer decision (2026-12): new host OS release rules merge without review, so the importer declares these.
const distroSingleSource: Record<string, NonNullable<RegistryV2Rule["singleSource"]>> = {
  "distro-alpine": { reason: "sole-publisher", note: "Alpine publishes the dates of its own release branches." },
  "distro-ubuntu": {
    reason: "second-source-unavailable",
    note: "The automated importer reads only distro-info-data.",
  },
};

export async function promoteDrafts(
  root: string,
  registry: RegistryV2,
  drafts: DraftRegistry,
  ids: readonly string[],
  today: string,
  otherRules?: readonly RegistryV2Rule[],
  supplied?: {
    evidence: GateEvidence;
    withCases<T>(rules: readonly RegistryV2Rule[], evaluate: () => Promise<T>): Promise<T>;
  },
) {
  const others =
    otherRules ??
    (await loadRegistries(join(root, "registry")))
      .filter(({ registry: entry }) => entry.ecosystem !== registry.ecosystem)
      .flatMap(({ registry: entry }) => entry.rules);
  const existing = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const proposed = new Map(drafts.rules.map((rule) => [rule.id, rule]));
  const proposedClaims = new Map((drafts.supportContext?.claims ?? []).map((claim) => [claim.id, claim]));
  const candidates = new Map<string, RegistryV2Rule>();
  const claimCandidates = new Map<string, SupportContextClaim>();
  const failed: Record<string, Record<string, string>> = {};
  for (const id of ids) {
    const claim = proposedClaims.get(id);
    if (claim) {
      claimCandidates.set(id, claim);
      continue;
    }
    const draft = proposed.get(id);
    if (!draft) throw new Error(`Missing promotion candidate: ${id}`);
    const current = existing.get(id);
    const retained = retainedRule(draft, [...others, ...existing.values()]);
    if (retained) {
      failed[id] = { [retained === id ? "ownership" : "no-duplicate"]: `Retain registry rule ${retained}` };
      continue;
    }
    const candidate = overlayDraft(current, draft);
    // Only new rules: a reviewed rule keeps what its reviewer recorded.
    const singleSource = distroSingleSource[drafts.importer];
    if (!current && singleSource) {
      candidate.singleSource ??= singleSource;
      if (!candidate.replacements)
        candidate.noSuccessor ??= { reason: "vendor-names-none", source: candidate.sources[0]!.url };
    }
    if (current?.deadline !== undefined && current.deadline !== candidate.deadline) {
      const sequence = current.calendarSequence;
      candidate.calendarSequence = (isCalendarSequence(sequence) ? sequence : 0) + 1;
    }
    candidate.provenance.importer = drafts.importer;
    candidate.provenance.method = "imported";
    candidates.set(id, candidate);
  }

  // Re-evaluate the surviving batch if a failed amendment restored its previous
  // rule. All recorded outcomes must match the registry CI will actually see.
  while (candidates.size) {
    const rules = [...others, ...new Map([...existing, ...candidates]).values()];
    const evaluate = supplied
      ? await supplied.withCases(rules, () => machineGates(root, rules, today, supplied.evidence))
      : await machineGates(root, rules, today);
    for (const [id, rule] of candidates) {
      const outcomes = evaluate(rule, existing.has(id));
      const problems = outcomes.filter(({ entry }) => entry.tool === gateVersion && entry.result !== "pass");
      if (problems.length) {
        failed[id] = Object.fromEntries(problems.map(({ entry, reason }) => [entry.check, reason!]));
      } else {
        recordMachineTrail(
          rule,
          outcomes.map(({ entry }) => entry),
          today,
          true,
        );
        rule.confidence = gateConfidence(rule)!;
      }
    }
    const rejected = [...candidates.keys()].filter((id) => Object.hasOwn(failed, id));
    if (rejected.length === 0) break;
    for (const id of rejected) candidates.delete(id);
  }

  const rules = registry.rules.map((rule) => candidates.get(rule.id) ?? rule);
  rules.push(...[...candidates.values()].filter(({ id }) => !existing.has(id)));
  const promoted = ids.filter((id) => candidates.has(id) || claimCandidates.has(id));
  const supportContext = mergedSupportContext(registry.supportContext, claimCandidates);
  return {
    registry: {
      ...registry,
      rules: rules.map((rule) => (candidates.has(rule.id) ? canonicalRule(rule) : rule)),
      ...(supportContext !== undefined && { supportContext }),
    },
    promoted,
    failed,
  };
}
