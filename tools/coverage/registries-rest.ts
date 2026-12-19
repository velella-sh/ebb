import { metric } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { purlIdentity } from "../../src/purl.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";

export const REGISTRIES_REST_PATH = "metrics/coverage/registries-rest.json";
export const registriesRest = ["dotnet", "php", "go", "rust"] as const;
type Ecosystem = (typeof registriesRest)[number];

// Named in the inferred declaration of buildCoverage.
export interface RegistryMeasurement {
  source: string;
  checked: number;
  scope: string;
  downloadFloor?: number;
  depth?: number;
  candidatePurls: string[];
  [measurement: string]: unknown;
}

export interface RegistriesRestCoverage {
  observedAt: string;
  measurements: Record<Ecosystem, RegistryMeasurement>;
  coverage: ReturnType<typeof registryRestCoverage>;
  packedChecks: { id: string; purl: string; version: string }[];
}

export function registryRestCoverage(
  measurements: RegistriesRestCoverage["measurements"],
  rules: readonly RegistryV2Rule[],
) {
  return Object.fromEntries(
    registriesRest.map((ecosystem) => {
      const found = rules.filter((rule) => rule.ecosystem === ecosystem && rule.event === "deprecated");
      const packages = new Set(found.map(({ purl }) => purlIdentity(purl)));
      const cohort = new Set(measurements[ecosystem].candidatePurls.map(purlIdentity));
      const covered = [...cohort].filter((purl) => packages.has(purl)).length;
      return [
        ecosystem,
        {
          rules: found.filter(({ purl }) => cohort.has(purlIdentity(purl))).length,
          candidates: cohort.size,
          covered,
          percent: cohort.size ? Number(((100 * covered) / cohort.size).toFixed(2)) : null,
        },
      ];
    }),
  ) as Record<Ecosystem, { rules: number; candidates: number; covered: number; percent: number | null }>;
}

export function renderRegistriesRest(coverage: RegistriesRestCoverage): string[] {
  return [
    "## Registry deprecation coverage",
    "",
    `Candidate observations from ${coverage.observedAt}. Coverage is calculated for the observed cohort of each registry.`,
    "",
    "| Registry | Observation scope | Packages checked | Candidates | Rules | Candidates covered |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
    ...registriesRest.map((ecosystem) => {
      const row = coverage.coverage[ecosystem];
      const measurement = coverage.measurements[ecosystem];
      return `| ${ecosystem} | ${measurement.scope} | ${measurement.checked} | ${row.candidates} | ${row.rules} | ${row.covered} (${row.percent ?? "—"}%) |`;
    }),
    "",
  ];
}

export async function readRegistriesRest(root = "."): Promise<RegistriesRestCoverage> {
  const data = await readFile(join(root, REGISTRIES_REST_PATH), "utf8");
  return JSON.parse(data) as RegistriesRestCoverage;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const report = await readRegistriesRest();
  const rules = await Promise.all(
    registriesRest.map(async (ecosystem) => {
      const registry = JSON.parse(await readFile(`registry/${ecosystem}.json`, "utf8")) as RegistryV2;
      return registry.rules;
    }),
  );
  report.coverage = registryRestCoverage(report.measurements, rules.flat());
  await writeFile(REGISTRIES_REST_PATH, JSON.stringify(metric(report), null, 2) + "\n");
}
