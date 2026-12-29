// Difference between resolved trees and real installs. Pure functions over recorded evidence, so it replays offline.

export const registries = ["npm", "pypi", "cargo"] as const;
export type TreeRegistry = (typeof registries)[number];

export interface RootEvidence {
  registry: TreeRegistry;
  name: string;
  /** `name@version` of everything the real installer selected, or null when it failed. */
  real: string[] | null;
  /** `name@version` of the resolved tree, root first. */
  ours: string[];
  /** Omissions the resolver reported: reason and the dependency it names. */
  issues: [reason: string, name: string][];
  /** For a really installed entry the tree lacks, the installed entries that depend on it. */
  parents?: Record<string, string[]>;
  error?: string;
}

export interface Measurement {
  measuredAt: string;
  commit: string | null;
  asOf: string;
  environment: Record<string, string>;
  roots: RootEvidence[];
}

const nameOf = (entry: string) => entry.slice(0, entry.lastIndexOf("@"));

/** Why one package is on a single side. The first matching cause wins. */
function causes(root: RootEvidence, real: readonly string[]) {
  const inReal = new Set(real);
  const inOurs = new Set(root.ours);
  const realNames = new Set(real.map(nameOf));
  const ourNames = new Set(root.ours.map(nameOf));
  const rootDiffers = !root.ours[0] || !inReal.has(root.ours[0]);
  const reasons = new Map<string, string>();
  for (const [reason, name] of root.issues) if (!reasons.has(name)) reasons.set(name, reason);
  const direct = (entry: string) => (ourNames.has(nameOf(entry)) ? "different-version" : reasons.get(nameOf(entry)));
  // A package without a cause of its own takes the cause of the nearest installed dependent that has one.
  function inherited(entry: string) {
    const seen = new Set([entry]);
    // A Set visits what is added while it is walked, which makes this breadth first.
    for (const next of seen) {
      const cause = direct(next);
      if (cause) return cause;
      for (const parent of root.parents?.[next] ?? []) if (!inOurs.has(parent)) seen.add(parent);
    }
    return "under-another-difference";
  }
  const missing = real
    .filter((entry) => !inOurs.has(entry))
    .map((entry) => (rootDiffers ? "root-version" : inherited(entry)));
  const extra = root.ours
    .filter((entry) => !inReal.has(entry))
    .map((entry) => {
      if (rootDiffers) return "root-version";
      return realNames.has(nameOf(entry)) ? "different-version" : "only-in-resolved";
    });
  return { missing, extra };
}

const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 10_000) / 10_000 : null);

function count(values: readonly string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)));
}

function summarizeRegistry(roots: readonly RootEvidence[]) {
  const compared = roots.filter((root) => root.real !== null && !root.error);
  let realPackages = 0;
  let resolvedPackages = 0;
  let matched = 0;
  let exact = 0;
  const missing: string[] = [];
  const extra: string[] = [];
  for (const root of compared) {
    const real = [...new Set(root.real)];
    const ours = [...new Set(root.ours)];
    const found = causes({ ...root, ours }, real);
    realPackages += real.length;
    resolvedPackages += ours.length;
    matched += real.length - found.missing.length;
    if (!found.missing.length && !found.extra.length) exact++;
    missing.push(...found.missing);
    extra.push(...found.extra);
  }
  return {
    roots: roots.length,
    compared: compared.length,
    exactTrees: exact,
    exactRate: rate(exact, compared.length),
    realPackages,
    resolvedPackages,
    matched,
    /** Share of really installed `name@version` pairs that the resolved tree has. */
    recall: rate(matched, realPackages),
    /** Share of resolved `name@version` pairs that were really installed. */
    precision: rate(matched, resolvedPackages),
    missingByCause: count(missing),
    extraByCause: count(extra),
  };
}

export function summarize(evidence: Measurement) {
  return {
    schemaVersion: "ebb.tree-accuracy.v1",
    measuredAt: evidence.measuredAt,
    commit: evidence.commit,
    asOf: evidence.asOf,
    environment: evidence.environment,
    ecosystems: Object.fromEntries(
      registries.map((registry) => [
        registry,
        summarizeRegistry(evidence.roots.filter((root) => root.registry === registry)),
      ]),
    ),
  };
}

const percent = (value: number | null) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);

export function renderPage(report: ReturnType<typeof summarize>) {
  const rows = Object.entries(report.ecosystems);
  const table = (header: string, lines: string[]) => `${header}\n${lines.join("\n")}`;
  return `---
title: "Accuracy of trees at a date"
description: "How far resolved dependency trees differ from real npm, pip and Cargo installs."
layout: doc
permalink: /tree-accuracy/
---

A [tree at a date](spec/tree-at-date.md) is resolved from registry metadata. This page measures how far it differs from what npm, pip and Cargo select for the same package on the same day.

Measured with the registries pinned to ${report.asOf}: [every tree](https://github.com/velella-sh/ebb/blob/main/metrics/tree-accuracy/evidence.json) and [all rates](https://github.com/velella-sh/ebb/blob/main/metrics/tree-accuracy/report.json).

## Difference per ecosystem

${table(
  "| Registry | Trees compared | Identical | Installed found | Resolved installed |\n| --- | --- | --- | --- | --- |",
  rows.map(
    ([name, row]) =>
      `| ${name} | ${row.compared} of ${row.roots} | ${percent(row.exactRate)} | ${percent(row.recall)} of ${row.realPackages} | ${percent(row.precision)} of ${row.resolvedPackages} |`,
  ),
)}

Identical means both sides have the same set of package versions. Installed found is the share of really installed package versions that the resolved tree has. Resolved installed is the reverse share. A tree is not compared when the real installer failed or a registry could not be read; the evidence file gives the reason.

## Causes

A missing package without an omission of its own counts under the cause of the nearest installed package that depends on it.

${table(
  "| Registry | Side | Cause | Package versions |\n| --- | --- | --- | --- |",
  rows.flatMap(([name, row]) => [
    ...Object.entries(row.missingByCause).map(([cause, n]) => `| ${name} | Missing | \`${cause}\` | ${n} |`),
    ...Object.entries(row.extraByCause).map(([cause, n]) => `| ${name} | Extra | \`${cause}\` | ${n} |`),
  ]),
)}

| Cause | Meaning |
| --- | --- |
| \`root-version\` | The installer chose another version of the requested package, so the whole tree is counted here |
| \`different-version\` | Both sides have the package at different versions: installers deduplicate and backtrack, and each resolved edge takes the highest match |
| \`under-another-difference\` | The package sits below a branch that already differs and no omission explains that branch |
| \`only-in-resolved\` | The installer did not select the package at all |
| Other names | The omission the resolver reported for that package, as in the [resolution limits](spec/tree-at-date.md) |

## Method

The [tree accuracy workflow](https://github.com/velella-sh/ebb/blob/main/.github/workflows/tree-accuracy.yml) takes an evenly spaced sample of the [crawl cohort](registry-crawl.md) on a disposable ${report.environment.platform} runner. No package code runs: npm installs with scripts disabled, pip resolves wheels only, and Cargo writes a lockfile and lists its normal dependencies without building.

The resolved side reads the same registry records through the same graph builder as a data release. It reads every dependency it asks for, so packages outside the crawl cohort do not add differences here; in a published graph they are missing. Registry records are read on the day of the run, so a later yank or removal can change a repeated result. The rates can be recomputed from the recorded trees without the network:

\`\`\`bash
npm run build
node dist/tools/tree-accuracy/harness.js report
\`\`\`
`;
}
