import { readFileSync } from "node:fs";
import { formatPurl, purlIdentity, PurlError } from "../../src/purl.js";
import { compareText } from "../rules/successors-audit.js";
import { createHash } from "node:crypto";
import { loadRegistries } from "../sources/check-sources.js";
import { publicComponents, type ScanRow } from "../repo-scan/report.js";
import type { SelectionSnapshot } from "../repo-scan/select.js";
import { newestTopPackages, TOP_PACKAGES_DIRECTORY } from "../coverage/top-packages.js";
import type { Gap } from "../coverage/gaps.js";

export interface GapInput {
  purl: string;
  source: string;
}
export interface Discovery {
  purl: string;
  sources: Record<string, number>;
}

export function collect(inputs: Iterable<GapInput>, covered: Set<string>) {
  const gaps = new Map<string, Map<string, number>>();
  for (const { purl, source } of inputs) {
    let key: string;
    try {
      key = purlIdentity(purl);
    } catch (error) {
      if (error instanceof PurlError) continue;
      throw error;
    }
    if (covered.has(key)) continue;
    const counts = gaps.get(key) ?? new Map<string, number>();
    counts.set(source, (counts.get(source) ?? 0) + 1);
    gaps.set(key, counts);
  }
  return [...gaps]
    .sort(([a], [b]) => compareText(a, b))
    .map(([purl, counts]) => ({
      purl,
      sources: Object.fromEntries([...counts].sort(([a], [b]) => compareText(a, b))),
    }));
}

// Only these repository-owned public lockfiles can contribute sample names.
export function* samples() {
  for (const source of [
    "package-lock.json",
    "fuzz/package-lock.json",
    "tests/renovate/runner/package-lock.json",
    "tools/ci-pins/package-lock.json",
    ".github/npm/eval/package-lock.json",
    ".github/npm/site/package-lock.json",
    ".github/npm/historical/package-lock.json",
  ]) {
    const lock = JSON.parse(readFileSync(source, "utf8"));
    for (const [path, item] of Object.entries(lock.packages) as [string, { resolved?: string; name?: string }][]) {
      if (!item.resolved?.startsWith("https://registry.npmjs.org/")) continue;
      const spec = item.name ?? path.split("node_modules/").at(-1)!;
      const slash = spec.indexOf("/");
      yield {
        source,
        purl: formatPurl({
          type: "npm",
          name: spec.slice(slash + 1),
          ...(slash >= 0 && { namespace: spec.slice(0, slash) }),
        }),
      };
    }
  }
}

export async function weeklyInputs(scan: string, asOf: string, entries: Pick<Gap, "component">[]) {
  const raw = readFileSync(scan, "utf8");
  if (
    createHash("sha256").update(raw).digest("hex") !==
    "d915687db6b4de4fd7b604f6582dbb2eaa2034f959c50dd9c169a288a0b183f0"
  )
    throw new Error("Unexpected repo-scan-2026-12-05 results");
  const rows = raw
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as ScanRow);
  const pins = JSON.parse(readFileSync("tools/repo-scan/repos.json", "utf8"));
  const search = JSON.parse(readFileSync("tools/repo-scan/search.json", "utf8")) as SelectionSnapshot;
  const components = publicComponents(
    rows,
    pins,
    search.pages.flatMap((page) => page.repositories),
  );
  const covered = new Set(
    (await loadRegistries("registry")).flatMap(({ registry }) => registry.rules.map((rule) => purlIdentity(rule.purl))),
  );
  const top = await newestTopPackages(TOP_PACKAGES_DIRECTORY, asOf);
  const report = [
    ...new Set([
      ...entries.map((row) => row.component),
      ...(top?.registries.flatMap((row) => row.missing.map((gap) => gap.purl)) ?? []),
    ]),
  ];
  return collect(
    [
      ...components,
      ...samples(),
      ...report.filter((purl) => purl.startsWith("pkg:")).map((purl) => ({ source: "coverage", purl })),
    ],
    covered,
  );
}
