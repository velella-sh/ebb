import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { formatPurl, purlIdentity } from "../../src/purl.js";
import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { loadRegistries } from "../check-sources.js";
import { markdownText } from "../successors-audit.js";
import { scanFlags, type FlagObservation } from "./top-flags.js";
import { fetchTopList, packageRegistries, TOP_N, type PackageRegistry, type TopList } from "./top-lists.js";

export { TOP_N, packageRegistries };
export { npmFlag, pypiFlags } from "./top-flags.js";

export const TOP_PACKAGES_DIRECTORY = "metrics/top-packages";

export interface TopPackageMissing {
  purl: string;
  rank: number;
  name: string;
  version?: string;
  flag: string;
  url: string;
}

export interface TopPackageResult {
  registry: PackageRegistry;
  snapshot: Omit<TopList, "packages">;
  checked: number;
  unavailable: number;
  flagged: number;
  covered: number;
  percentage: number | null;
  missing: TopPackageMissing[];
}

export interface TopPackageMetrics {
  date: string;
  dataVersion: string;
  checkout: string;
  registries: TopPackageResult[];
}

function identity(registry: PackageRegistry, name: string): string {
  const slash = name.indexOf("/");
  return purlIdentity(
    slash < 0
      ? formatPurl({ type: registry, name })
      : formatPurl({ type: registry, namespace: name.slice(0, slash), name: name.slice(slash + 1) }),
  );
}

export function coversPackage(rules: readonly RegistryV2Rule[], purl: string, version?: string): boolean {
  return (
    version !== undefined && rules.some((rule) => purlIdentity(rule.purl) === purl && versContains(rule.vers, version))
  );
}

export function measureRegistry(
  list: TopList,
  observations: readonly FlagObservation[],
  rules: readonly RegistryV2Rule[],
): TopPackageResult {
  const { packages, ...snapshot } = list;
  if (observations.length !== packages.length) throw new Error(`Incomplete observations for ${list.registry}.`);
  const missing: TopPackageMissing[] = [];
  let flagged = 0;
  let unavailable = 0;
  for (const [index, entry] of observations.entries()) {
    const expected = packages[index]!;
    if (expected.name !== entry.name || expected.rank !== entry.rank) {
      throw new Error(`Unmatched observation at ${list.registry} rank ${expected.rank}.`);
    }
    if (entry.unavailable) unavailable++;
    if (!entry.flag) continue;
    flagged++;
    const purl = identity(list.registry, entry.name);
    if (!coversPackage(rules, purl, entry.version)) {
      missing.push({
        purl,
        rank: entry.rank,
        name: entry.name,
        ...(entry.version ? { version: entry.version } : {}),
        flag: entry.flag.status === entry.flag.text ? entry.flag.status : `${entry.flag.status}: ${entry.flag.text}`,
        url: entry.url,
      });
    }
  }
  const covered = flagged - missing.length;
  return {
    registry: list.registry,
    snapshot,
    checked: packages.length,
    unavailable,
    flagged,
    covered,
    percentage: flagged ? (covered / flagged) * 100 : null,
    missing,
  };
}

export async function newestTopPackages(directory: string, asOf: string): Promise<TopPackageMetrics | undefined> {
  const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const file = files
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/u.test(name) && name.slice(0, 10) <= asOf)
    .sort()
    .at(-1);
  if (!file) return undefined;
  const measured = JSON.parse(await readFile(join(directory, file), "utf8")) as TopPackageMetrics;
  if (
    measured.date !== file.slice(0, 10) ||
    measured.registries.length !== packageRegistries.length ||
    measured.registries.some(
      (row, index) =>
        row.registry !== packageRegistries[index] ||
        !/^[\da-f]{64}$/u.test(row.snapshot.sha256) ||
        row.covered + row.missing.length !== row.flagged ||
        row.percentage !== (row.flagged ? (row.covered / row.flagged) * 100 : null),
    )
  )
    throw new Error(`Invalid package coverage metrics in ${file}.`);
  return measured;
}

export const percentLabel = (percentage: number | null): string =>
  percentage === null ? "n/a" : `${percentage.toFixed(1)}%`;
export const registryLabel = (registry: PackageRegistry): string => (registry === "npm" ? "npm" : "PyPI");

export function renderTopPackages(metrics: TopPackageMetrics): string[] {
  return [
    "## Coverage of flagged top packages",
    "",
    `Package flags were checked on ${metrics.date} UTC against checkout \`${metrics.checkout}\` (site data pin ${markdownText(metrics.dataVersion)}).`,
    "",
    ...metrics.registries.map(
      (row) =>
        `- ${registryLabel(row.registry)}: ${row.covered} of ${row.flagged} flagged packages covered (${percentLabel(row.percentage)}). Sample: ${row.checked} packages, ${row.unavailable} unavailable or without a reported status. Ranking snapshot ${row.snapshot.sourceDate}, SHA-256 \`${row.snapshot.sha256}\`.`,
    ),
    "",
  ];
}

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      checkout: { type: "string" },
      root: { type: "string" },
      out: { type: "string" },
      limit: { type: "string" },
      date: { type: "string" },
    },
  });
  const date = values.date ?? new Date().toISOString().slice(0, 10);
  const checkout = values.checkout;
  const directory = values.out ?? TOP_PACKAGES_DIRECTORY;
  const root = values.root ?? ".";
  const limit = values.limit === undefined ? TOP_N : Number(values.limit);
  if (
    !checkout ||
    !/^[\da-f]{40}$/u.test(checkout) ||
    !isIsoDate(date) ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > TOP_N
  ) {
    throw new Error(
      "Expected --checkout COMMIT and optional --root DIRECTORY --out DIRECTORY --limit 1–1000 --date YYYY-MM-DD.",
    );
  }
  const config = parse(await readFile(join(root, ".github/workflows/deploy-site.yml"), "utf8"));
  const dataVersion = config.jobs.build.env.SITE_DATA_VERSION as string;
  if (!/^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/u.test(dataVersion)) throw new Error("Invalid Pages data version.");
  const [lists, registries] = await Promise.all([
    Promise.all(packageRegistries.map((registry) => fetchTopList(registry, limit))),
    loadRegistries(join(root, "registry")),
  ]);
  const rules = registries.flatMap(({ registry }) => registry.rules);
  const observed = await Promise.all(
    lists.map(async (list) => {
      const observations = await scanFlags(list);
      return { list, observations, result: measureRegistry(list, observations, rules) };
    }),
  );
  const metrics = { date, dataVersion, checkout, registries: observed.map(({ result }) => result) };
  // Complete all registry reads before making files visible to the publishing job.
  await mkdir(directory, { recursive: true });
  const write = (name: string, value: unknown) =>
    writeFile(join(directory, name), JSON.stringify(value, null, 2) + "\n");
  await Promise.all([
    ...observed.map(({ list, observations }) =>
      write(`${list.registry}-${date}.json`, { ...list, packages: observations }),
    ),
    write(`${date}.json`, metrics),
  ]);
  console.log(renderTopPackages(metrics).join("\n"));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
