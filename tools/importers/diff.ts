// Shows a reviewer exactly what an importer's drafts would change in a registry.
//
//   node dist/tools/importers/diff.js drafts.json registry/nodejs.json [--out diff.json]
//
// Applying a draft means overlaying the fields the importer sets onto the existing rule. Fields an
// importer never sets (migration steps, usage matchers, hand-written text) are left alone, so they are
// never reported as changes. A rule is reported as removed only when this same importer drafted it
// earlier and no longer does; hand-written rules and other importers' rules are never "removed".
// Provenance always differs between a draft and a reviewed rule, so it is not compared.
//
// A reviewer who has compared a draft with the registry and decided to keep the registry as it is can
// acknowledge that exact draft in tools/importers/acknowledged.json (`--fingerprints` prints the entries).
// An acknowledged draft is left out of the added and changed lists, so it stops reopening the weekly
// pull request; if the source later drafts something different, the fingerprint no longer matches and
// the rule is reported again.

import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

import type { EvidenceSource } from "../../src/domain.js";
import { validateRegistryV2 } from "../../src/registry.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import type { SupportContextClaim } from "../../src/support-context.js";
import { canonicalByLegacy, canonicalRule } from "./canonical.js";
import type { DraftRegistry } from "./types.js";

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export interface SourceChange {
  added: EvidenceSource[];
  removed: EvidenceSource[];
  /** Same URL, different title. */
  retitled: { url: string; before: string; after: string }[];
}

export interface ChangedRule {
  id: string;
  /** Changes to the rule's own dates (`deadline`). */
  dates: FieldChange[];
  /** Changes to the evidence the rule cites; null when the sources are the same. */
  sources: SourceChange | null;
  /** Every other changed field, in registry field order. */
  fields: FieldChange[];
}

export interface DraftDiff {
  importer: string;
  ecosystem: string;
  added: RegistryV2Rule[];
  changed: ChangedRule[];
  /** Rules this importer drafted before that it no longer drafts. */
  removed: RegistryV2Rule[];
  unchanged: string[];
  /** Drafts a reviewer compared with the registry and chose to leave out; see acknowledged.json. */
  acknowledged: string[];
  /**
   * Added drafts that describe the same component and versions as an existing rule with a different id.
   * Accepting both would give one package two rules, so a reviewer should pick one id.
   */
  duplicates: { draft: string; existing: string }[];
  /** Source-linked support claims this importer adds or updates. */
  supportContext?: {
    added: SupportContextClaim[];
    changed: { id: string; before: SupportContextClaim; after: SupportContextClaim }[];
    unchanged: string[];
  };
}

export const ACKNOWLEDGED_FILE = "tools/importers/acknowledged.json";

/** Draft rules a reviewer has accepted as different from the registry, keyed `<importer>:<rule id>`. */
export type Acknowledged = Record<string, string>;

function hashFields(fields: object): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalRule(fields)))
    .digest("hex")
    .slice(0, 16);
}

function deadlineEvidence(value: RegistryV2Rule["noDeadline"]) {
  return value && { reason: value.reason, source: value.source };
}

/** A stable digest of the draft's claims and sources, excluding review and retrieval metadata. */
export function fingerprint(rule: RegistryV2Rule): string {
  const { provenance: _provenance, sources, ...rest } = rule;
  return hashFields({
    ...rest,
    ...(rule.noDeadline && { noDeadline: deadlineEvidence(rule.noDeadline) }),
    sources: sources.map(({ accessedAt: _accessedAt, ...source }) => source),
  });
}

// Acknowledgements recorded before the canonical PURL switch hash the legacy generic keys.
function withLegacyPurls(rule: RegistryV2Rule): RegistryV2Rule {
  const legacy = new Map([...canonicalByLegacy()].map(([from, to]) => [to, from]));
  const swap = (purl: string) => legacy.get(purl) ?? purl;
  return {
    ...rule,
    purl: swap(rule.purl),
    ...(rule.replacements && {
      replacements: rule.replacements.map((entry) => (entry.purl ? { ...entry, purl: swap(entry.purl) } : entry)),
    }),
  };
}

function agreesWithAcknowledgement(rule: RegistryV2Rule, acknowledged: string | undefined): boolean {
  if (acknowledged === undefined) return false;
  return [rule, withLegacyPurls(rule)].some((candidate) => {
    if (acknowledged === fingerprint(candidate)) return true;
    // Continue accepting the original hashes for existing acknowledgements.
    const { provenance: _provenance, sources, ...rest } = candidate;
    return (
      acknowledged === hashFields({ ...rest, sources }) ||
      acknowledged === hashFields({ ...rest, sources: sources.map(({ accessedAt: _accessedAt, ...source }) => source) })
    );
  });
}

export async function loadAcknowledged(path = ACKNOWLEDGED_FILE): Promise<Acknowledged> {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as { acknowledged?: Acknowledged };
    return parsed.acknowledged ?? {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

const DATE_FIELDS = ["deadline"];
const NOT_COMPARED = new Set(["id", "provenance", "sources", ...DATE_FIELDS]);

function sourceChange(before: EvidenceSource[], after: EvidenceSource[]): SourceChange | null {
  const urlsBefore = new Map(before.map((source) => [source.url, source]));
  const urlsAfter = new Map(after.map((source) => [source.url, source]));
  const change: SourceChange = {
    added: after.filter((source) => !urlsBefore.has(source.url)).sort((a, b) => a.url.localeCompare(b.url)),
    removed: before.filter((source) => !urlsAfter.has(source.url)).sort((a, b) => a.url.localeCompare(b.url)),
    retitled: [],
  };
  for (const [url, source] of [...urlsAfter].sort(([a], [b]) => a.localeCompare(b))) {
    const previous = urlsBefore.get(url);
    if (previous && previous.title !== source.title)
      change.retitled.push({ url, before: previous.title, after: source.title });
  }
  return change.added.length + change.removed.length + change.retitled.length === 0 ? null : change;
}

function ruleChange(existing: RegistryV2Rule, draft: RegistryV2Rule): ChangedRule | null {
  const before = existing as unknown as Record<string, unknown>;
  const after = draft as unknown as Record<string, unknown>;
  const change: ChangedRule = { id: draft.id, dates: [], sources: null, fields: [] };

  for (const field of DATE_FIELDS) {
    if (field in after && !isDeepStrictEqual(before[field], after[field]))
      change.dates.push({ field, before: before[field] ?? null, after: after[field] });
  }
  change.sources = sourceChange(existing.sources, draft.sources);
  for (const key of Object.keys(canonicalRule(after))) {
    if (NOT_COMPARED.has(key) || (key === "noSuccessor" && before.replacements !== undefined)) continue;
    if (
      key === "noDeadline" &&
      isDeepStrictEqual(deadlineEvidence(existing.noDeadline), deadlineEvidence(draft.noDeadline))
    )
      continue;
    if (!isDeepStrictEqual(before[key], after[key]))
      change.fields.push({ field: key, before: before[key] ?? null, after: after[key] });
  }
  return change.dates.length + change.fields.length === 0 && change.sources === null ? null : change;
}

/** Overlay the fields owned by the importer and keep verified archive metadata
 * when the draft still cites the same source. */
export function overlayDraft(current: RegistryV2Rule | undefined, draft: RegistryV2Rule): RegistryV2Rule {
  const sources = new Map(current?.sources.map((source) => [source.url, source]));
  const { reviewers: _reviewers, checks: _checks, ...observation } = draft.provenance;
  const merged: RegistryV2Rule = {
    ...current,
    ...draft,
    sources: draft.sources.map((source) => ({ ...sources.get(source.url), ...source })),
    provenance: {
      ...current?.provenance,
      ...observation,
      observedAt: current?.provenance.observedAt ?? draft.provenance.observedAt,
    },
  };
  // A new observation can omit a successor without invalidating the verified incumbent.
  if (merged.replacements !== undefined) delete merged.noSuccessor;
  return merged;
}

export function componentRangeKey(rule: Pick<RegistryV2Rule, "purl" | "vers">): string {
  return `${rule.purl} ${rule.vers}`;
}

/** Stable claim identity for change detection and quarantine hashing; retrieval dates are ignored. */
export function supportContextClaimSignature(claim: SupportContextClaim): string {
  return JSON.stringify({
    id: claim.id,
    layer: claim.layer,
    purl: claim.purl,
    vers: claim.vers,
    status: claim.status,
    ...(claim.scope ? { scope: claim.scope } : {}),
    ...(claim.requiresEntitlement !== undefined ? { requiresEntitlement: claim.requiresEntitlement } : {}),
    ...(claim.effectiveFrom ? { effectiveFrom: claim.effectiveFrom } : {}),
    ...(claim.effectiveTo ? { effectiveTo: claim.effectiveTo } : {}),
    ...(claim.conditions ? { conditions: claim.conditions } : {}),
    sources: claim.sources.map(({ accessedAt: _accessedAt, ...source }) => source),
  });
}

export function diffDrafts(drafts: DraftRegistry, registry: RegistryV2, acknowledged: Acknowledged = {}): DraftDiff {
  if (drafts.ecosystem !== registry.ecosystem) {
    throw new Error(`Drafts are for "${drafts.ecosystem}" but the registry is "${registry.ecosystem}".`);
  }
  const existing = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const drafted = new Set(drafts.rules.map((rule) => rule.id));
  const diff: DraftDiff = {
    importer: drafts.importer,
    ecosystem: drafts.ecosystem,
    added: [],
    changed: [],
    removed: [],
    unchanged: [],
    acknowledged: [],
    duplicates: [],
  };
  const byIdentity = new Map<string, RegistryV2Rule>();
  for (const rule of [...registry.rules].sort((a, b) => a.id.localeCompare(b.id))) {
    const key = componentRangeKey(rule);
    if (!byIdentity.has(key)) byIdentity.set(key, rule);
  }

  for (const draft of [...drafts.rules].sort((a, b) => a.id.localeCompare(b.id))) {
    const current = existing.get(draft.id);
    const reviewed = agreesWithAcknowledgement(draft, acknowledged[`${drafts.importer}:${draft.id}`]);
    if (!current) {
      if (reviewed) {
        diff.acknowledged.push(draft.id);
        continue;
      }
      diff.added.push(draft);
      const same = byIdentity.get(componentRangeKey(draft));
      if (same) diff.duplicates.push({ draft: draft.id, existing: same.id });
      continue;
    }
    const change = ruleChange(current, draft);
    if (!change) diff.unchanged.push(draft.id);
    else if (reviewed) diff.acknowledged.push(draft.id);
    else diff.changed.push(change);
  }
  const observed = drafts.observedPurls === undefined ? undefined : new Set(drafts.observedPurls);
  diff.removed = registry.rules
    .filter(
      (rule) =>
        rule.provenance.importer === drafts.importer &&
        !drafted.has(rule.id) &&
        (observed === undefined || observed.has(rule.purl)),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  if (drafts.supportContext) {
    const existingClaims = new Map((registry.supportContext?.claims ?? []).map((claim) => [claim.id, claim]));
    const claims = [...drafts.supportContext.claims].sort((a, b) => a.id.localeCompare(b.id));
    const supportContext: NonNullable<DraftDiff["supportContext"]> = { added: [], changed: [], unchanged: [] };
    for (const claim of claims) {
      const current = existingClaims.get(claim.id);
      if (!current) supportContext.added.push(claim);
      else if (supportContextClaimSignature(current) === supportContextClaimSignature(claim))
        supportContext.unchanged.push(claim.id);
      else supportContext.changed.push({ id: claim.id, before: current, after: claim });
    }
    diff.supportContext = supportContext;
  }
  return diff;
}

export function hasChanges(diff: DraftDiff): boolean {
  return (
    diff.added.length +
      diff.changed.length +
      diff.removed.length +
      (diff.supportContext?.added.length ?? 0) +
      (diff.supportContext?.changed.length ?? 0) >
    0
  );
}

const show = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));

/** A short terminal summary of a diff. */
export function renderDiffText(diff: DraftDiff): string {
  const lines = [`${diff.importer} → registry/${diff.ecosystem}.json`];
  for (const rule of diff.added) {
    lines.push(`+ ${rule.id}  (${rule.event}, ${rule.purl} ${rule.vers})`);
    const duplicate = diff.duplicates.find((entry) => entry.draft === rule.id);
    if (duplicate) lines.push(`    same component and versions as existing rule ${duplicate.existing}`);
  }
  for (const rule of diff.changed) {
    lines.push(`~ ${rule.id}`);
    for (const change of rule.dates) lines.push(`    ${change.field}: ${show(change.before)} → ${show(change.after)}`);
    if (rule.sources) {
      for (const source of rule.sources.added) lines.push(`    source added: ${source.url}`);
      for (const source of rule.sources.removed) lines.push(`    source removed: ${source.url}`);
      for (const source of rule.sources.retitled)
        lines.push(`    source retitled: ${source.url}: ${source.before} → ${source.after}`);
    }
    for (const change of rule.fields) lines.push(`    ${change.field}: ${show(change.before)} → ${show(change.after)}`);
  }
  for (const rule of diff.removed) lines.push(`- ${rule.id}`);
  for (const claim of diff.supportContext?.added ?? [])
    lines.push(`+ ${claim.id}  (support context: ${claim.status}, ${claim.purl} ${claim.vers})`);
  for (const change of diff.supportContext?.changed ?? []) lines.push(`~ ${change.id}  (support context)`);
  const left = diff.acknowledged.length > 0 ? `, ${diff.acknowledged.length} acknowledged` : "";
  const claims = diff.supportContext
    ? `; ${diff.supportContext.added.length} support claim(s) added, ${diff.supportContext.changed.length} changed`
    : "";
  lines.push(
    `${diff.added.length} added, ${diff.changed.length} changed, ${diff.removed.length} removed, ${diff.unchanged.length} unchanged${left}${claims}`,
  );
  return `${lines.join("\n")}\n`;
}

export async function main(argv: string[]): Promise<number> {
  const files: string[] = [];
  let out: string | undefined;
  let fingerprints = false;
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]!;
    if (argument === "--out")
      out =
        argv[++index] ??
        (() => {
          throw new Error("--out needs a value.");
        })();
    else if (argument === "--fingerprints") fingerprints = true;
    else if (argument.startsWith("--")) throw new Error(`Unknown option ${argument}.`);
    else files.push(argument);
  }
  if (files.length !== 2) throw new Error("Usage: diff <drafts.json> <registry.json> [--out FILE] [--fingerprints]");
  const drafts = JSON.parse(await readFile(files[0]!, "utf8")) as DraftRegistry;
  const registry = validateRegistryV2(JSON.parse(await readFile(files[1]!, "utf8")) as unknown);
  const diff = diffDrafts(drafts, registry, await loadAcknowledged());
  if (fingerprints) {
    const reported = new Set([...diff.added.map((rule) => rule.id), ...diff.changed.map((rule) => rule.id)]);
    for (const rule of drafts.rules.filter((item) => reported.has(item.id)))
      process.stdout.write(`"${drafts.importer}:${rule.id}": "${fingerprint(rule)}"\n`);
    return 0;
  }
  if (out) await writeFile(out, `${JSON.stringify(diff, null, 2)}\n`);
  process.stdout.write(renderDiffText(diff));
  return hasChanges(diff) ? 10 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      process.stderr.write(`${(error as Error).message}\n`);
      process.exit(1);
    },
  );
}
