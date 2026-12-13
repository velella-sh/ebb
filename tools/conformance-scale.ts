// Build the `scale` conformance profile: a deterministic 100,000-rule dataset and vectors that sample it.
// The dataset is never committed. The conformance asset job generates it from the registry and this definition.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface ScaleDefinition {
  profile: string;
  version: number;
  seed: number;
  rules: number;
  samples: number;
  asOf: string;
}

interface Rule {
  id: string;
  ecosystem: string;
  purl: string;
  vers: string;
  event: string;
  deadline?: string;
  usage?: Array<{ kind: string }>;
  "x-usage"?: { scope?: string };
  [key: string]: unknown;
}

interface Registry {
  schemaVersion: string;
  ecosystem: string;
  rules: Rule[];
  [key: string]: unknown;
}

export interface ScaleVector {
  id: string;
  ecosystem: string;
  query: { purl: string; version: string; asOf: string };
  expected: { status: "affected"; event: string; deadline: string | null; matchedRuleIds: string[] };
}

export interface ScaleProfile {
  /** Registry documents keyed by ecosystem. */
  registries: Map<string, Registry>;
  vectors: { profile: string; version: number; seed: number; rules: number; asOf: string; vectors: ScaleVector[] };
}

export function readScaleDefinition(root: string): ScaleDefinition {
  return JSON.parse(readFileSync(join(root, "conformance/profiles/scale.json"), "utf8")) as ScaleDefinition;
}

function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function readRegistries(root: string): Registry[] {
  return readdirSync(join(root, "registry"))
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(root, "registry", name), "utf8")) as Registry)
    .filter((registry) => registry.schemaVersion === "ebb.registry.v2" && registry.rules.length > 0);
}

// Give a copied rule its own package name, so every rule in the profile has a unique identity.
function rename(rule: Rule, suffix: string): Rule {
  const match = /^([^@?#]*)(.*)$/u.exec(rule.purl);
  return { ...rule, id: `${rule.id}${suffix}`, purl: `${match?.[1]}${suffix}${match?.[2]}` };
}

// A version the rule's range includes, or undefined when the range has no simple lower bound.
export function versionInRange(vers: string): string | undefined {
  const constraints = vers.slice(vers.indexOf("/") + 1).split("|");
  if (constraints.some((constraint) => constraint.startsWith("!="))) return undefined;
  const bound = constraints.find((constraint) => constraint.startsWith(">=") || /^=[^=<>]/u.test(constraint));
  const version = bound?.replace(/^>?=/u, "");
  // Skip encoded or build-metadata versions: they are not portable across version schemes.
  return version && /^[A-Za-z0-9.-]+$/u.test(version) ? version : undefined;
}

export function buildScaleProfile(root: string, definition = readScaleDefinition(root)): ScaleProfile {
  const originals = readRegistries(root);
  const random = generator(definition.seed);
  const total = originals.reduce((sum, registry) => sum + registry.rules.length, 0);
  let cumulative = 0;
  let previous = 0;
  const registries = new Map<string, Registry>();
  for (const original of originals) {
    cumulative += original.rules.length;
    const assigned = Math.round((definition.rules * cumulative) / total);
    const size = assigned - previous;
    previous = assigned;
    const pool = [...original.rules];
    for (let index = pool.length - 1; index > 0; index--) {
      const other = Math.floor(random() * (index + 1));
      [pool[index], pool[other]] = [pool[other] as Rule, pool[index] as Rule];
    }
    const rules = Array.from({ length: size }, (_, index) =>
      rename(pool[index % pool.length] as Rule, `-scale-${original.ecosystem}-${index}`),
    );
    registries.set(original.ecosystem, { ...original, rules });
  }

  const all = [...registries.values()].flatMap((registry) =>
    registry.rules.map((rule) => ({ rule, file: registry.ecosystem })),
  );
  const vectors: ScaleVector[] = [];
  const stride = all.length / definition.samples;
  for (let sample = 0; sample < definition.samples; sample++) {
    // One seeded pick inside each stride spreads the samples across every ecosystem.
    const start = Math.floor((sample + random()) * stride);
    for (let offset = 0; offset < all.length; offset++) {
      const { rule, file } = all[(start + offset) % all.length] as { rule: Rule; file: string };
      // Only rules already in effect on the observation day, so every sample has one plain answer.
      if (rule.event === "scheduled-end-of-life" || (rule.deadline !== undefined && rule.deadline > definition.asOf))
        continue;
      // Source-usage and symbol-only rules do not give a component verdict.
      if (rule["x-usage"]?.scope === "source" || rule.usage?.every(({ kind }) => kind === "symbol")) continue;
      const version = versionInRange(rule.vers);
      if (version === undefined) continue;
      vectors.push({
        id: `scale-${String(sample + 1).padStart(4, "0")}`,
        ecosystem: file,
        query: { purl: rule.purl, version, asOf: definition.asOf },
        expected: {
          status: "affected",
          event: rule.event,
          deadline: rule.deadline ?? null,
          matchedRuleIds: [rule.id],
        },
      });
      break;
    }
  }
  const { profile, version, seed, rules, asOf } = definition;
  return { registries, vectors: { profile, version, seed, rules, asOf, vectors } };
}
