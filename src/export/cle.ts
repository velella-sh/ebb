import { BUNDLED_ECOSYSTEMS } from "../data-bundle.js";
import { getActiveData } from "../data-source.js";
import type { ActiveData } from "../data-source.js";
import { parsePurl, purlIdentity } from "../purl.js";
import { validateRegistryV2 } from "../registry.js";
import type { LifecycleEvent, RegistryV2Rule } from "../registry.js";
import { parseVers, validateVersVersions } from "../vers.js";

export const CLE_SCHEMA = "https://tc54.org/schemas/cle/cle-1.0.0.schema.json";

export interface CleEvent {
  id: number;
  type: "endOfSupport" | "endOfLife" | "supersededBy";
  effective: string;
  published: string;
  versions: Array<{ range: string }>;
  supportId?: string;
  supersededByVersion?: string;
}

interface CleSupport {
  id: string;
  description: string;
  url?: string;
}

export interface CleDocument {
  $schema: string;
  identifier: string;
  updatedAt: string;
  events: CleEvent[];
  definitions?: { support: CleSupport[] };
}

const supportPrograms: Partial<Record<LifecycleEvent, CleSupport>> = {
  "end-of-support": { id: "ebb", description: "Standard support under the publisher's documented policy." },
  "end-of-active-support": { id: "ebb-active", description: "The publisher's active support program." },
  "end-of-extended-support": { id: "ebb-extended", description: "The publisher's extended support program." },
};

function exactSuccessor(rule: RegistryV2Rule): string | undefined {
  if (rule["x-cle"]?.supersession !== true) return undefined;
  const versions = new Set<string>();
  for (const replacement of rule.replacements ?? []) {
    if (replacement.kind !== "successor" || purlIdentity(replacement.purl) !== rule.purl) continue;
    const { version } = parsePurl(replacement.purl);
    if (!replacement.vers) {
      if (version) versions.add(version);
      continue;
    }
    const range = parseVers(replacement.vers);
    const [constraint] = range.constraints;
    if (
      range.constraints.length === 1 &&
      constraint?.comparator === "=" &&
      (!version || version === constraint.version)
    ) {
      validateVersVersions(range);
      versions.add(constraint.version);
    }
  }
  // CLE carries one version only. Keep an ambiguous successor in its original rule.
  return versions.size === 1 ? versions.values().next().value : undefined;
}

/** A snapshot's IDs are local to that snapshot, in first-observed order. */
function cleDocument(
  identifier: string,
  rules: readonly RegistryV2Rule[],
): { document?: CleDocument; skipped: number } {
  const group = [...rules].sort((a, b) => {
    const left = `${a.provenance.observedAt}/${a.id}`;
    const right = `${b.provenance.observedAt}/${b.id}`;
    return left < right ? -1 : left > right ? 1 : 0;
  });
  const events: CleEvent[] = [];
  const definitions = new Map<string, CleSupport>();
  let skipped = 0;
  let reviewedThrough = "";
  for (const rule of group) {
    if (!rule.deadline || rule.confidence === "tentative" || rule.usage?.some((usage) => usage.kind === "symbol")) {
      skipped++;
      continue;
    }
    const common = {
      effective: `${rule.deadline}T00:00:00Z`,
      published: `${rule.provenance.observedAt}T00:00:00Z`,
      versions: [{ range: rule.vers }],
    };
    const support = supportPrograms[rule.event];
    const source = rule.sources[0]?.url;
    const initialCount = events.length;
    if (support && source) {
      const key = `${support.id}/${source}`;
      let definition = definitions.get(key);
      if (!definition) {
        const samePhase = [...definitions.values()].filter(
          (item) => item.id === support.id || item.id.startsWith(`${support.id}-policy-`),
        );
        definition = {
          ...support,
          url: source,
          id: samePhase.length ? `${support.id}-policy-${samePhase.length + 1}` : support.id,
        };
        definitions.set(key, definition);
      }
      events.push({ ...common, id: events.length + 1, type: "endOfSupport", supportId: definition.id });
    } else if (
      (rule.event === "end-of-life" || rule.event === "scheduled-end-of-life") &&
      rule["x-cle"]?.terminal === true
    ) {
      events.push({ ...common, id: events.length + 1, type: "endOfLife" });
    }
    const supersededByVersion = exactSuccessor(rule);
    if (supersededByVersion) {
      events.push({ ...common, id: events.length + 1, type: "supersededBy", supersededByVersion });
    }
    if (events.length === initialCount) skipped++;
    else if (rule.provenance.reviewedAt > reviewedThrough) reviewedThrough = rule.provenance.reviewedAt;
  }
  if (events.length === 0) return { skipped };
  return {
    skipped,
    document: {
      $schema: CLE_SCHEMA,
      identifier,
      updatedAt: `${reviewedThrough}T00:00:00Z`,
      events: events.reverse(),
      ...(definitions.size ? { definitions: { support: [...definitions.values()] } } : {}),
    },
  };
}

/**
 * Projects dated component rules into deterministic CLE snapshots. Deprecation and removal
 * lack a direct CLE equivalent. Terminal retirement and exact successors need explicit evidence.
 * @deprecated Import from `@velella/ebb` instead; subpath imports will be removed in 1.0.
 */
export function exportCle(rules: readonly RegistryV2Rule[]): { documents: CleDocument[]; skipped: number } {
  const groups = new Map<string, RegistryV2Rule[]>();
  for (const rule of rules) {
    const group = groups.get(rule.purl) ?? [];
    group.push(rule);
    groups.set(rule.purl, group);
  }
  const documents: CleDocument[] = [];
  let skipped = 0;
  for (const identifier of [...groups.keys()].sort()) {
    const projection = cleDocument(identifier, groups.get(identifier)!);
    skipped += projection.skipped;
    if (projection.document) documents.push(projection.document);
  }
  return { documents, skipped };
}

/** Reads every registry from the same offline, optionally pinned data source as scans. */
export async function exportActiveCle(data?: ActiveData): Promise<ReturnType<typeof exportCle>> {
  const active = data ?? (await getActiveData());
  const registries = await Promise.all(
    BUNDLED_ECOSYSTEMS.map(async (ecosystem) => validateRegistryV2(await active.read(`registry/${ecosystem}.json`))),
  );
  return exportCle(registries.flatMap((registry) => registry.rules));
}
