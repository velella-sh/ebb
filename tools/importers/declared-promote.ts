import { writeRegistry } from "../build/registry-shards.js";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { validateRegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { parseVers, validateVersVersions, versContains } from "../../src/vers.js";
import { loadRegistries } from "../sources/check-sources.js";
import { caseMatcher, type RuleCase } from "../rules/rule-cases.js";
import { type Capture, matchingClaimReferences } from "../rule-checks/machine/claim.js";
import { readGateEvidence, saveGateEvidence, type GateEvidence } from "../rule-checks/machine/recording.js";
import { promoteDrafts, renderPromotion } from "./promote.js";
import type { DraftRegistry } from "./types.js";

export type DeclaredPromotion = {
  /** Rules written to a registry, by rule ID. */
  promoted: string[];
  /** Gate failures that kept a rule out, by rule ID then gate. Nothing is skipped silently. */
  failed: Record<string, Record<string, string>>;
};

const sha256 = (body: string) => createHash("sha256").update(body).digest("hex");
const home = { npm: "npm", pypi: "python" } as const;

/** The registry file that carries a component: the one already holding its rules, else its ecosystem's default. */
async function targetRegistry(root: string, rule: Pick<RegistryV2Rule, "id" | "purl">) {
  const registries = await loadRegistries(join(root, "registry"));
  const holder = registries.find(({ registry }) =>
    registry.rules.some((entry) => entry.id === rule.id || entry.purl === rule.purl),
  );
  if (holder) return holder.registry.ecosystem;
  const type = /^pkg:([a-z]+)\//u.exec(rule.purl)?.[1] as keyof typeof home | undefined;
  if (!type || !(type in home)) throw new Error(`No registry for ${rule.purl}.`);
  return home[type];
}

function casePair(rule: RegistryV2Rule) {
  const range = parseVers(rule.vers);
  const bounds = range.constraints.flatMap((entry) => ("version" in entry ? [entry.version] : []));
  const versions = [...bounds, "0.0.0", "999999.0.0"].filter((version) => {
    try {
      validateVersVersions(`vers:${range.scheme}/${version}`);
      return true;
    } catch {
      return false;
    }
  });
  return [
    versions.find((version) => versContains(rule.vers, version)),
    versions.find((version) => !versContains(rule.vers, version)),
  ];
}

/**
 * Take declared drafts through the same machine gates as every other automatic promotion. The pinned
 * declaration is re-read, captured as evidence, and each rule gets one matching and one non-matching case.
 * A rule that fails a gate is returned in `failed` and never written.
 */
export async function promoteDeclared(options: {
  root: string;
  drafts: DraftRegistry;
  today: string;
  fetchText(url: string): Promise<string>;
}): Promise<DeclaredPromotion> {
  const { root, drafts, today } = options;
  const result: DeclaredPromotion = { promoted: [], failed: {} };
  const byRegistry = new Map<string, RegistryV2Rule[]>();
  for (const rule of drafts.rules) {
    const ecosystem = await targetRegistry(root, rule);
    byRegistry.set(ecosystem, [...(byRegistry.get(ecosystem) ?? []), { ...rule, ecosystem }]);
  }

  for (const [ecosystem, rules] of byRegistry) {
    const path = join(root, "registry", `${ecosystem}.json`);
    const casePath = join(root, "cases", `${ecosystem}.json`);
    const [original, originalCases, current] = await Promise.all([
      readFile(path, "utf8"),
      readFile(casePath, "utf8"),
      readGateEvidence(root),
    ]);
    const registry = validateRegistryV2(JSON.parse(original));
    const captures = new Map(current.captures.map((entry) => [entry.url, entry]));
    const prepared: RegistryV2Rule[] = [];
    for (const rule of rules) {
      try {
        const sources = [];
        for (const source of rule.sources) {
          const known = captures.get(source.url);
          const body = known?.body ?? (await options.fetchText(source.url));
          captures.set(source.url, known ?? { url: source.url, sha256: sha256(body), at: today, body });
          sources.push({ ...source, accessedAt: captures.get(source.url)!.at });
        }
        prepared.push({ ...rule, sources });
      } catch (error) {
        result.failed[rule.id] = { "source-reachable": (error as Error).message };
      }
    }
    if (!prepared.length) continue;

    const claims = { ...current.claims };
    for (const rule of prepared) claims[rule.id] = matchingClaimReferences(rule, captures as Map<string, Capture>);
    const evidence: GateEvidence = { captures: [...captures.values()], claims };
    const document = (all: readonly RegistryV2Rule[]) => {
      const doc = JSON.parse(originalCases) as { cases: RuleCase[] };
      const match = caseMatcher(all);
      const changed = new Set<string>();
      for (const rule of all.filter(({ id }) => prepared.some((entry) => entry.id === id))) {
        changed.add(rule.purl);
        for (const version of casePair(rule)) {
          if (
            version &&
            !doc.cases.some((entry) => entry.purl === rule.purl && entry.version === version && !entry.scope)
          )
            doc.cases.push({ purl: rule.purl, version, rules: [] });
        }
      }
      for (const entry of doc.cases) if (changed.has(entry.purl)) entry.rules = match(entry);
      return `${JSON.stringify(doc, null, 2)}\n`;
    };

    const outcome = await promoteDrafts(
      root,
      registry,
      { ...drafts, ecosystem, rules: prepared },
      prepared.map(({ id }) => id),
      today,
      undefined,
      {
        evidence,
        async withCases<T>(all: readonly RegistryV2Rule[], evaluate: () => Promise<T>) {
          await writeFile(casePath, document(all));
          try {
            return await evaluate();
          } finally {
            await writeFile(casePath, originalCases);
          }
        },
      },
    );
    Object.assign(result.failed, outcome.failed);
    if (!outcome.promoted.length) continue;
    writeRegistry(path, renderPromotion(original, outcome.registry, outcome.promoted));
    await writeFile(casePath, document(outcome.registry.rules));
    const accepted = new Set(outcome.promoted);
    await saveGateEvidence(root, {
      captures: evidence.captures,
      claims: Object.fromEntries(Object.entries(claims).filter(([id]) => accepted.has(id) || id in current.claims)),
    });
    result.promoted.push(...outcome.promoted);
  }
  return result;
}
