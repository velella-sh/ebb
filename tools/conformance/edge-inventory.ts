import { readFile, readdir } from "node:fs/promises";
import type { RegistryV2Rule } from "../../src/registry.js";
import { parseVers, type VersRange } from "../../src/vers.js";

interface Shape {
  requirement: string;
  shape: string;
}

const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));
const ranges = new Map<string, VersRange>();
function rangeFor(vers: string): VersRange {
  let range = ranges.get(vers);
  if (!range) {
    range = parseVers(vers);
    ranges.set(vers, range);
  }
  return range;
}

function rangeEdges({ scheme, constraints, all }: VersRange) {
  const intervals = constraints.filter(({ comparator }) => comparator === "=" || comparator.startsWith(">"));
  const disjoint =
    intervals.length +
      Number(constraints.find(({ comparator }) => comparator !== "!=")?.comparator.startsWith("<") ?? false) >
    1;
  const prerelease = constraints.some(({ version }) => {
    if (scheme === "pypi") return /(?:a|b|rc|dev)\d/i.test(version);
    if (scheme === "maven") return /(?:alpha|beta|milestone|rc|snapshot)/i.test(version);
    return /^v?\d+(?:\.\d+)+-[0-9a-z]/i.test(version);
  });
  return {
    comparators: all ? ["*"] : constraints.map(({ comparator }) => comparator),
    disjoint,
    prerelease,
    epoch: constraints.some(({ version }) => /^\d+!/.test(version)),
  };
}

function ruleShapes(rule: RegistryV2Rule): Shape[] {
  const range = rangeFor(rule.vers);
  const { comparators, disjoint, prerelease, epoch } = rangeEdges(range);
  const vers = [
    ...comparators,
    ...(disjoint ? ["disjoint intervals"] : []),
    ...(prerelease ? ["prerelease bound"] : []),
    ...(epoch ? ["epoch"] : []),
  ];
  return [
    ...vers.map((shape) => ({ requirement: "ELF-MATCH-02", shape: `${range.scheme} ${shape}` })),
    ...(rule.deadline === undefined ? [{ requirement: "ELF-EVENT-01", shape: `undated ${rule.event}` }] : []),
    ...(rule.replacements ?? []).map(({ kind, vers }) => ({
      requirement: "ELF-RULE-03",
      shape: vers ? `${kind} with VERS` : kind,
    })),
  ];
}

function replacementChains(rules: readonly RegistryV2Rule[]) {
  const targets = new Map<string, Set<string>>();
  for (const { purl, replacements } of rules) {
    if (!replacements?.length) continue;
    const edges = targets.get(purl) ?? new Set<string>();
    for (const replacement of replacements) edges.add(replacement.purl);
    targets.set(purl, edges);
  }
  const chains: { length: number; purls: string[] }[] = [];
  function walk(path: string[], current: string) {
    const next = [...(targets.get(current) ?? [])].filter((target) => !path.includes(target));
    if (!next.length && path.length > 2) chains.push({ length: path.length - 1, purls: path });
    for (const target of next) walk([...path, target], target);
  }
  for (const start of targets.keys()) walk([start], start);
  return chains.sort((a, b) => b.length - a.length || a.purls.join().localeCompare(b.purls.join()));
}

const rules = (
  await Promise.all(
    (
      await readdir("registry")
    )
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map(async (name) => {
        const document = (await readJson(`registry/${name}`)) as { rules?: RegistryV2Rule[] };
        return document.rules ?? [];
      }),
  )
).flat();
if (!rules.length) throw new Error("No registry rules were loaded.");

const schemes: Record<
  string,
  { comparators: Record<string, number>; disjoint: number; prerelease: number; epoch: number }
> = {};
const undatedByEvent: Record<string, number> = {};
for (const rule of rules) {
  const range = rangeFor(rule.vers);
  const { comparators, disjoint, prerelease, epoch } = rangeEdges(range);
  const counts = (schemes[range.scheme] ??= { comparators: {}, disjoint: 0, prerelease: 0, epoch: 0 });
  for (const comparator of comparators) counts.comparators[comparator] = (counts.comparators[comparator] ?? 0) + 1;
  counts.disjoint += Number(disjoint);
  counts.prerelease += Number(prerelease);
  counts.epoch += Number(epoch);
  if (rule.deadline === undefined) undatedByEvent[rule.event] = (undatedByEvent[rule.event] ?? 0) + 1;
}

const storedPurls = new Set(rules.map(({ purl }) => purl));
const aliases = ((await readJson("registry/aliases.json")) as { aliases: { purl: string; canonical?: string }[] })
  .aliases;
const aliasesByStoredPurl: Record<string, number> = {};
for (const { purl, canonical } of aliases) {
  if (canonical && storedPurls.has(purl)) aliasesByStoredPurl[purl] = (aliasesByStoredPurl[purl] ?? 0) + 1;
}

const vectors = (
  await Promise.all(
    ["matching", "events", "predictions", "aliases", "vers-edges", "dates", "replacements"].map(async (name) => {
      try {
        return (await readJson(`conformance/vectors/${name}.json`)) as {
          rules: RegistryV2Rule[];
          aliases?: unknown[];
          expected: { replacements?: unknown[] };
        }[];
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
      }
    }),
  )
).flat();
const covered = new Set(
  vectors.flatMap(({ rules, aliases, expected }) => [
    ...rules.flatMap(ruleShapes).map(({ shape }) => shape),
    ...(aliases?.length ? ["canonical PURL alias"] : []),
    ...(expected.replacements && replacementChains(rules).length ? ["replacement chain"] : []),
  ]),
);
const chains = replacementChains(rules);
const observed = [
  ...rules.flatMap(ruleShapes),
  ...(Object.keys(aliasesByStoredPurl).length ? [{ requirement: "ELF-MATCH-06", shape: "canonical PURL alias" }] : []),
  ...(chains.length ? [{ requirement: "ELF-RULE-03", shape: "replacement chain" }] : []),
];
const uncovered = [
  ...new Map(observed.filter(({ shape }) => !covered.has(shape)).map((item) => [item.shape, item])).values(),
];

console.log(
  JSON.stringify(
    {
      schemes,
      undated: Object.values(undatedByEvent).reduce((sum, count) => sum + count, 0),
      undatedByEvent,
      aliasesByStoredPurl,
      longestReplacementChain: chains[0] ?? null,
      replacementChains: chains,
      uncovered,
    },
    null,
    2,
  ),
);
