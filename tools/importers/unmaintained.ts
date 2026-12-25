import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parsePurl, purlIdentity } from "../../src/purl.js";
import { isIsoDate, type RegistryV2, validateRegistryV2 } from "../../src/registry.js";
import {
  publicationAge,
  type UnmaintainedEvidence,
  type UnmaintainedPackage,
} from "../../src/data-update/unmaintained.js";
import { writeRegistry } from "../build/registry-shards.js";
import { githubSlug } from "../declared/find-candidates.js";
import type { AliasEntry } from "../purl/purl-aliases-endoflife.js";
import { abandonmentOf } from "./packagist-list.js";
import { normalizeProject } from "./pypi.js";
import { mapCoveredProducts } from "./release-history.js";

export const inactivityThresholdDays = 730;

type Publication = string | number | null;
type Observation = {
  ecosystem: string;
  purl: string;
  checks: Check[];
};
/** What the registry metadata declares, and the package name the repository's own manifest states. */
export interface RepositoryLink {
  declared?: string;
  manifest?: { name: string; url: string };
}
type Check = { title: string; url: string } & (
  | ({ kind: "github-repository"; data: { full_name: string; archived: boolean } } & RepositoryLink)
  | { kind: "packagist"; expected: string; data: { name: string; versions: unknown[] } }
  | { kind: "pypi"; expected: string; data: { name: string; status?: string; uploads: Publication[] } }
  | { kind: "publications"; dates: Publication[] }
  | { kind: "unavailable"; reason: string }
);
export interface UnmaintainedCapture {
  observedAt: string;
  packages: Observation[];
}

function dayOf(value: Publication): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString().slice(0, 10);
  }
  if (typeof value !== "string" || !isIsoDate(value.slice(0, 10))) return;
  if (value.length === 10) return value;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : undefined;
}

const manifestNames: Record<string, (name: string) => string> = {
  npm: (name) => name,
  composer: (name) => name.toLowerCase(),
  pypi: normalizeProject,
  cargo: (name) => name.toLowerCase().replaceAll("_", "-"),
};

/**
 * The repository a package is published from, or undefined when that is uncertain. Go and Actions purls name their
 * repository. Elsewhere the registry must declare it under its current name and its manifest must name the package,
 * which rejects renamed or transferred repositories, unlisted monorepo members and forks that kept upstream metadata.
 */
export function verifiedRepository(purl: string, fullName: string, link: RepositoryLink): string | undefined {
  const { type, namespace, name } = parsePurl(purl);
  const path = namespace ? `${namespace}/${name}` : name;
  const actual = fullName.toLowerCase();
  let slug: string | undefined;
  if (type === "github") slug = path;
  else if (type === "golang") slug = /^github\.com\/([^/]+\/[^/]+)/iu.exec(path)?.[1];
  else {
    const comparable = manifestNames[type];
    const { manifest } = link;
    if (!comparable || !manifest || comparable(manifest.name) !== comparable(path)) return;
    if (!manifest.url.toLowerCase().startsWith(`https://github.com/${actual}/`)) return;
    slug = githubSlug(link.declared);
  }
  return slug?.toLowerCase() === actual ? actual : undefined;
}

export function normalizeObservations(capture: UnmaintainedCapture) {
  const { observedAt } = capture;
  if (!isIsoDate(observedAt)) throw new Error("An evidence capture needs a UTC observation day.");
  const registries = new Map<string, UnmaintainedPackage[]>();
  const unavailable: { purl: string; url: string; reason: string }[] = [];
  const unverified: { purl: string; url: string }[] = [];
  const seen = new Set<string>();
  for (const { ecosystem, purl, checks } of capture.packages) {
    if (!/^[a-z][a-z0-9-]*$/.test(ecosystem) || purlIdentity(purl) !== purl || seen.has(purl)) {
      throw new Error(`Invalid or duplicate package observation: ${purl}`);
    }
    seen.add(purl);
    const evidence: UnmaintainedEvidence[] = [];
    for (const check of checks) {
      const source = { title: check.title, url: check.url, accessedAt: observedAt };
      const explicit = (kind: "registry-abandoned" | "repository-archived") =>
        evidence.push({ kind, confidence: "confirmed", observedAt, source });
      const missing = (reason: string) => unavailable.push({ purl, url: check.url, reason });
      const publications = (dates: Publication[]) => {
        const days = dates.map(dayOf);
        // A missing timestamp could hide a newer publication. Keep future-dated captures out too.
        if (days.length === 0 || days.some((day) => day === undefined || day > observedAt)) {
          missing("The publication inventory has missing, invalid, or future timestamps.");
          return;
        }
        const lastPublishedAt = (days as string[]).sort().at(-1)!;
        if (publicationAge(lastPublishedAt, observedAt) >= inactivityThresholdDays) {
          evidence.push({
            kind: "publication-inactive",
            confidence: "low",
            observedAt,
            source,
            lastPublishedAt,
            thresholdDays: inactivityThresholdDays,
          });
        }
      };
      switch (check.kind) {
        case "github-repository":
          if (typeof check.data.full_name !== "string" || typeof check.data.archived !== "boolean") {
            missing("The GitHub response does not identify a source repository and archive flag.");
          } else if (!verifiedRepository(purl, check.data.full_name, check)) {
            // Not `unavailable`: an earlier observation through this link must not be retained.
            unverified.push({ purl, url: check.url });
          } else if (check.data.archived) explicit("repository-archived");
          break;
        case "packagist": {
          if (check.data.name !== check.expected) {
            missing("The Packagist response identifies a different package.");
            break;
          }
          const flag = abandonmentOf(check.data.versions);
          if (flag === "conflict" || flag === "unusable") missing("The Packagist abandonment flag is ambiguous.");
          else if (flag !== "none") explicit("registry-abandoned");
          break;
        }
        case "pypi":
          if (normalizeProject(check.data.name) !== check.expected) {
            missing("The PyPI response identifies a different project.");
            break;
          }
          if (check.data.status === "archived") explicit("registry-abandoned");
          else if (check.data.status === undefined) missing("PyPI did not publish a project-status marker.");
          publications(check.data.uploads);
          break;
        case "publications":
          publications(check.dates);
          break;
        case "unavailable":
          missing(check.reason);
          break;
        default:
          throw new Error(`Unknown observation input for ${purl}.`);
      }
    }
    if (evidence.length === 0) continue;
    const rows = registries.get(ecosystem) ?? [];
    rows.push({ purl, evidence });
    registries.set(ecosystem, rows);
  }
  return { registries, unavailable, unverified };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({
    options: { capture: { type: "string" }, catalog: { type: "string" }, write: { type: "boolean" } },
  });
  if (!values.capture || !values.catalog) throw new Error("--capture and --catalog are required.");
  const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const capture: UnmaintainedCapture = read(values.capture);
  const { registries, unavailable, unverified } = normalizeObservations(capture);
  const aliases: AliasEntry[] = read("registry/aliases.json").aliases;
  const rows = [...registries.values()].flat();
  const catalog: unknown = read(values.catalog);
  const coverage = mapCoveredProducts(catalog, aliases, capture.packages);
  const matched = mapCoveredProducts(catalog, aliases, rows);
  const report = {
    schemaVersion: "ebb.coverage.unmaintained.v1",
    measuredAt: capture.observedAt,
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    catalog: {
      source: "https://endoflife.date/api/v1/products/full",
      products: coverage.total,
      sampledProducts: Object.fromEntries(coverage.mapped),
      productsWithEvidence: Object.fromEntries(matched.mapped),
    },
    observedPackages: capture.packages.length,
    packagesWithEvidence: rows.length,
    signals: Object.fromEntries(
      ["repository-archived", "registry-abandoned", "publication-inactive"].map((kind) => [
        kind,
        rows.filter(({ evidence }) => evidence.some((item) => item.kind === kind)).length,
      ]),
    ),
    unavailable,
    unverifiedLinks: unverified,
  };
  if (values.write) {
    // Replace observations for the packages reviewed in this capture and preserve the rest.
    for (const ecosystem of new Set(capture.packages.map((item) => item.ecosystem))) {
      const path = `registry/${ecosystem}.json`;
      const original = readFileSync(path, "utf8");
      const registry: RegistryV2 = JSON.parse(original);
      const checked = new Set(capture.packages.filter((item) => item.ecosystem === ecosystem).map((item) => item.purl));
      const rows = new Map(registry.unmaintained?.map((row) => [row.purl, row]));
      const fresh = new Map(registries.get(ecosystem)?.map((row) => [row.purl, row]));
      for (const purl of checked) {
        const row = fresh.get(purl);
        // An unavailable source cannot retract a previously verified observation.
        if (unavailable.some((failure) => failure.purl === purl)) {
          const prior = rows.get(purl);
          if (prior) {
            const missing = new Set(
              unavailable.filter((failure) => failure.purl === purl).map((failure) => failure.url),
            );
            const retained = prior.evidence.filter(
              (item) =>
                missing.has(item.source.url) &&
                !row?.evidence.some((current) => current.kind === item.kind && current.source.url === item.source.url),
            );
            const evidence = [...(row?.evidence ?? []), ...retained];
            if (evidence.length) {
              rows.set(purl, { purl, evidence });
              continue;
            }
          }
        }
        if (row) rows.set(purl, row);
        else rows.delete(purl);
      }
      const previous = registry.unmaintained;
      if (rows.size) registry.unmaintained = [...rows.values()];
      else delete registry.unmaintained;
      validateRegistryV2(registry);
      if (JSON.stringify(previous) === JSON.stringify(registry.unmaintained)) continue;
      // The maintenance block is written last. Leave the source's existing rule bytes alone.
      const marker = ',\n  "unmaintained": ';
      const end = original.lastIndexOf("}");
      const start = previous ? original.lastIndexOf(marker) : end;
      const prefix = original.slice(0, start).trimEnd();
      const suffix = registry.unmaintained
        ? marker + JSON.stringify(registry.unmaintained, null, 2).replaceAll("\n", "\n  ")
        : "";
      const formatted = `${prefix}${suffix}\n}\n`;
      const text =
        start >= 0 && JSON.stringify(JSON.parse(formatted)) === JSON.stringify(registry)
          ? formatted
          : JSON.stringify(registry, null, 2) + "\n";
      writeRegistry(path, text);
    }
    writeFileSync("metrics/coverage/unmaintained.json", JSON.stringify(report, null, 2) + "\n");
  } else {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  }
}
