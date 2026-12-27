import { createHash } from "node:crypto";
import type { RegistryV2Rule } from "../../src/registry.js";
import { fingerprint, supportContextClaimSignature, type DraftDiff } from "../importers/diff.js";
import type { DraftRegistry } from "../importers/types.js";
import { policy } from "./budget.js";

export type Pending = { hash: string; confirmed: boolean; items?: Record<string, string> };
export type QuarantineEvent = "held" | "confirmed" | "dropped";

/** Drafts, claims, or a readable source that currently states nothing. */
export const hasContent = (drafts: DraftRegistry) => drafts.rules.length > 0 || !!drafts.supportContext?.claims.length;

export function sourceHash(drafts: DraftRegistry, source?: string): string {
  const parts: unknown[] = [
    source,
    drafts.importer,
    drafts.ecosystem,
    [...(drafts.observedPurls ?? [])].sort(),
    drafts.rules.map((rule) => [rule.id, fingerprint(rule)]).sort(([a], [b]) => a!.localeCompare(b!, "en")),
  ];
  if (drafts.supportContext)
    parts.push(
      drafts.supportContext.claims
        .map((claim) => [claim.id, supportContextClaimSignature(claim)])
        .sort(([a], [b]) => a!.localeCompare(b!, "en")),
    );
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

// A source pinned to the vendor's latest commit is the same claim on the next run.
const unpinned = (rule: RegistryV2Rule) =>
  fingerprint({
    ...rule,
    sources: rule.sources.map(({ archiveUrl: _url, archivedAt: _at, ...source }) => ({
      ...source,
      url: source.url.replace(/\/[a-f0-9]{40}\//u, "/"),
    })),
  });

/** One signature per proposed change, so a moving source can confirm the changes that stayed. */
export function changeSignatures(drafts: DraftRegistry, diff: DraftDiff): Record<string, string> {
  const proposed = new Map(drafts.rules.map((rule) => [rule.id, rule]));
  return Object.fromEntries([
    ...[...diff.added, ...diff.changed].map(({ id }) => [id, unpinned(proposed.get(id)!)]),
    ...diff.removed.map(({ id }) => [id, "removed"]),
    ...[...(diff.supportContext?.added ?? []), ...(diff.supportContext?.changed ?? []).map(({ after }) => after)].map(
      (claim) => [claim.id, supportContextClaimSignature(claim)],
    ),
  ]);
}

export function detectAnomalies(
  drafts: DraftRegistry | undefined,
  diff: DraftDiff | undefined,
  rules: RegistryV2Rule[],
) {
  if (!drafts || !diff || (!hasContent(drafts) && (!drafts.sourceRows || diff.removed.length)))
    return ["empty or failed source"];
  const before = new Map(rules.map((rule) => [rule.id, rule]));
  const replacements = new Map(drafts.rules.map((rule) => [rule.id, rule]));
  const changed = [...diff.added, ...diff.changed.map(({ id }) => replacements.get(id)!), ...diff.removed];
  if (!changed.length) return [];
  const byPublisher = new Map<string, Set<string>>();
  for (const rule of changed) {
    // Publisher URLs retain package namespaces, unlike a shared registry hostname.
    const publisher =
      rule.purl
        .replace(/^pkg:[^/]+\//u, "")
        .split("/")
        .slice(0, -1)
        .join("/") || (rule.sources[0] ? new URL(rule.sources[0].url).hostname : rule.purl);
    const packages = byPublisher.get(publisher) ?? new Set<string>();
    packages.add(rule.purl);
    byPublisher.set(publisher, packages);
  }
  for (const rule of diff.removed) before.delete(rule.id);
  for (const rule of [...diff.added, ...diff.changed.map(({ id }) => replacements.get(id)!)]) before.set(rule.id, rule);
  const eventShares = (entries: RegistryV2Rule[]) => {
    const counts = new Map<string, number>();
    for (const { event } of entries) counts.set(event, (counts.get(event) ?? 0) + 1);
    return new Map([...counts].map(([event, count]) => [event, count / entries.length]));
  };
  const old = eventShares(rules);
  const next = eventShares([...before.values()]);
  const events = new Set([...old.keys(), ...next.keys()]);
  return [
    ...[...byPublisher]
      .filter(([, packages]) => packages.size > policy.publisherPackages)
      .map(([publisher]) => `publisher spike: ${publisher}`),
    ...[...events]
      .filter((event) => Math.abs((old.get(event) ?? 0) - (next.get(event) ?? 0)) > policy.eventShare)
      .map((event) => `event share shifted: ${event}`),
  ].sort();
}

export function quarantine(
  prior: Pending | undefined,
  hash: string | undefined,
  reasons: string[],
  carried: boolean,
  items: Record<string, string> = {},
) {
  const events: QuarantineEvent[] = [];
  if (hash && prior && prior.hash !== hash && reasons.length) {
    // The source moved on, but what two runs read identically is still confirmed.
    const only = new Set(Object.keys(items).filter((id) => prior.items?.[id] === items[id]));
    if (only.size) {
      events.push("confirmed");
      if (only.size < Object.keys(items).length) events.push("held");
      return { events, allow: true, only, pending: { hash, confirmed: false, items } };
    }
  }
  if (prior && prior.hash !== hash) events.push("dropped");
  // An empty or failed source can never confirm removals, even on consecutive runs.
  if (!hash) return { events: [...events, "held" as const], allow: false };
  if (prior?.hash === hash) {
    if (!prior.confirmed) events.push("confirmed");
    return { events, allow: true, ...(carried && { pending: { hash, confirmed: true, items } }) };
  }
  if (reasons.length)
    return { events: [...events, "held" as const], allow: false, pending: { hash, confirmed: false, items } };
  return { events, allow: true };
}
