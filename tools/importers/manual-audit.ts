import { join } from "node:path";
import { loadRegistries } from "../sources/check-sources.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { sameClaim, type Ownership } from "./adopt.js";
import type { Locators } from "../vendor-drift/locator.js";
import { vendorPages } from "./vendor-page.js";
import { distroImporters } from "./distros.js";
import type { DraftRegistry } from "./types.js";

type ManualClass = "existing-importer" | "machine-feed" | "vendor-locator" | "no-automatable-source";

export interface ManualRow {
  id: string;
  registry: string;
  source: string;
  class: ManualClass;
  evidence: string;
}

export interface ManualAudit {
  at: string;
  target: number;
  counts: Record<ManualClass, number>;
  baselineCounts: Record<ManualClass, number>;
  baseline: number;
  adopted: (ManualRow & Ownership)[];
  remaining: ManualRow[];
}

export async function manualRules(root: string) {
  return (await loadRegistries(join(root, "registry")))
    .flatMap(({ registry }) => registry.rules)
    .filter(({ provenance }) => provenance.method === "manual");
}

export function verifyManualAudit(audit: ManualAudit, current: readonly RegistryV2Rule[]) {
  const rows = new Map(audit.remaining.map((row) => [row.id, row]));
  if (
    !Number.isInteger(audit.target) ||
    audit.baseline !== audit.adopted.length + rows.size ||
    current.length > audit.target ||
    rows.size !== current.length ||
    rows.size !== audit.remaining.length ||
    new Set(audit.adopted.map(({ id }) => id)).size !== audit.adopted.length
  )
    throw new Error("Manual rule count, target, or audit coverage is inconsistent.");
  const counts = { "existing-importer": 0, "machine-feed": 0, "vendor-locator": 0, "no-automatable-source": 0 };
  for (const rule of current) {
    const row = rows.get(rule.id);
    if (
      !row?.evidence.trim() ||
      !Object.hasOwn(counts, row.class) ||
      row.registry !== `registry/${rule.ecosystem}.json` ||
      !rule.sources.some(({ url }) => url === row.source)
    )
      throw new Error(`Missing manual-rule classification or evidence for ${rule.id}.`);
    counts[row.class]++;
  }
  for (const key of Object.keys(counts) as ManualClass[]) {
    const adopted = audit.adopted.filter((row) => row.class === key).length;
    if (audit.baselineCounts[key] !== counts[key] + adopted)
      throw new Error(`Baseline manual count for ${key} is stale.`);
    if (counts[key] !== audit.counts[key]) throw new Error(`Manual count for ${key} is stale.`);
  }
}

export function classifyManual(
  rule: RegistryV2Rule,
  drafts: readonly DraftRegistry[],
  locators: Locators,
  gateFailures?: string,
): ManualRow {
  const match = drafts.find((draft) => draft.rules.some((candidate) => sameClaim(rule, candidate)));
  const page = vendorPages.find(
    ({ purl, source }) => purl === rule.purl && rule.sources.some(({ url }) => url === source.url),
  );
  const distro = distroImporters.find(({ id }) => rule.purl === `pkg:generic/${id.slice("distro-".length)}`);
  const located = rule.sources.find(({ url, archiveUrl }) =>
    (locators[url] ?? locators[archiveUrl ?? ""] ?? []).some(({ targets }) =>
      targets.some(({ ruleId }) => ruleId === rule.id),
    ),
  );
  const source = rule.sources.find(({ url }) => url === page?.source.url) ?? located ?? rule.sources[0]!;
  const row = { id: rule.id, registry: `registry/${rule.ecosystem}.json`, source: source.url };
  if (match && !page && !distro)
    return {
      ...row,
      class: "existing-importer",
      evidence: `${match.importer}: ${gateFailures ?? "The matching draft has not passed adoption review."}`,
    };
  if (distro)
    return {
      ...row,
      class: "machine-feed",
      evidence: `${distro.sources[0]!.url}: ${gateFailures ?? "The official feed does not assert this exact range, lifecycle phase and deadline."}`,
    };
  if (page || located)
    return {
      ...row,
      class: "vendor-locator",
      evidence:
        gateFailures ??
        (page
          ? `${page.id}: the located row does not establish this exact range, lifecycle phase and deadline.`
          : "The evidence locator targets an existing claim. There is no verified release-enumerating importer for this rule."),
    };
  const different = drafts.find((draft) => draft.rules.some(({ purl }) => purl === rule.purl));
  return {
    ...row,
    class: "no-automatable-source",
    evidence: different
      ? `${different.importer} gives a different event, date or range for this component.`
      : "No verified importer draft, configured official feed, or deterministic locator establishes this claim from the cited source.",
  };
}
