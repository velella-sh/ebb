/**
 * Ubuntu support terms per source package, series and archive component, written as offline
 * support-context claims in `registry/distro.json`.
 *
 *   node dist/tools/importers/ubuntu-esm-depth.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/ubuntu-esm-depth.js --record   read the public sources again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { RegistryV2 } from "../../src/registry.js";
import type { SupportContextClaim } from "../../src/support-context.js";
import { versionScheme } from "../../src/vers.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { distroPackageSources, ubuntuPackagePages, ubuntuReleases } from "./distro-packages.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveContext } from "./kit/http.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/ubuntu-esm-depth.json";
export const RECORDING_PATH = "tests/importers/recordings/ubuntu-esm-depth/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/ubuntu-esm-depth/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/ubuntu-esm-depth.json";
export const REGISTRY_PATH = "registry/distro.json";
const TERMS_URL = "https://ubuntu.com/security/esm";
const REQUEST_CAP = 100;
const compare = versionScheme("deb").compare;

export interface UbuntuEsmSelection {
  schemaVersion: "ebb.ubuntu-esm-depth.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  packages: string[];
  series: string[];
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: UbuntuEsmSelection) {
  return sha256(JSON.stringify(core));
}

export interface UbuntuSeries {
  series: string;
  line: string;
  release: string;
  standard: string;
  esm: string;
  legacy: string;
}

export function seriesTerms(body: string, series: readonly string[], today: string): UbuntuSeries[] {
  // Unquoted upstream CSV; `ubuntuReleases` has already rejected a missing base column.
  const [header = [], ...lines] = body
    .trim()
    .split(/\r?\n/u)
    .map((line) => line.split(","));
  const rows = lines.map((line) => Object.fromEntries(header.map((column, i) => [column, line[i]])));
  const releases = ubuntuReleases(body, today);
  return series.map((name) => {
    const found = releases.find((release) => release.series === name);
    const row = rows.find((entry) => entry.series === name);
    if (!found || !row?.release || !row["eol-esm"] || !row["eol-legacy"])
      throw new ImporterError(`distro-info-data gives no complete support terms for ${name}.`);
    return {
      series: name,
      line: found.line,
      release: row.release,
      standard: found.deadline,
      esm: row["eol-esm"],
      legacy: row["eol-legacy"],
    };
  });
}

export interface ComponentObservation {
  name: string;
  series: string;
  url: string;
  /** Version to the archive components that published it in this series. */
  versions: Map<string, Set<string>>;
}

/** Reads the same Launchpad pages as `distro-packages`, keeping the archive component of each build. */
export async function observeComponents(
  context: ImporterContext,
  name: string,
  terms: readonly UbuntuSeries[],
): Promise<ComponentObservation[]> {
  const observations: ComponentObservation[] = [];
  for (const term of terms) {
    const release = {
      distro: "ubuntu" as const,
      line: term.line,
      series: term.series,
      deadline: term.standard,
      event: "end-of-life" as const,
    };
    const components = new Map<string, Set<string>>();
    const pages = ubuntuPackagePages(name, [release]);
    let page = pages.next();
    while (!page.done) {
      const body = await context.fetchText(page.value);
      const { entries } = JSON.parse(body) as {
        entries?: { source_package_version?: string; component_name?: string }[];
      };
      for (const entry of entries ?? [])
        if (entry.source_package_version && entry.component_name)
          components.set(
            entry.source_package_version,
            (components.get(entry.source_package_version) ?? new Set()).add(entry.component_name),
          );
      page = pages.next(body);
    }
    // The generator applies the pocket and status filter, and returns nothing for an unfinished page chain.
    if (!page.value.length) throw new ImporterError(`Incomplete Launchpad response for ${name} in ${term.series}.`);
    observations.push({
      name,
      series: term.series,
      url: page.value[0]!.url,
      versions: new Map(
        page.value.flatMap(({ versions }) => versions).map((v) => [v, components.get(v) ?? new Set<string>()]),
      ),
    });
  }
  return observations;
}

export function claimsFor(
  observation: ComponentObservation,
  term: UbuntuSeries,
  accessedAt: string,
): SupportContextClaim[] {
  const { name, series, url, versions } = observation;
  return (["main", "universe"] as const).flatMap((component) => {
    // A build published in both components is ambiguous, so it gets no claim.
    const list = [...versions]
      .filter(([, found]) => found.size === 1 && found.has(component))
      .map(([version]) => version)
      .sort(compare);
    if (!list.length) return [];
    const sources = [
      { title: "Ubuntu Pro Expanded Security Maintenance", url: TERMS_URL, accessedAt },
      {
        title: "Ubuntu release dates and support windows (distro-info-data)",
        url: distroPackageSources.ubuntu.url,
        accessedAt,
      },
      { title: `Ubuntu ${name} publishing records (${series})`, url, accessedAt },
    ];
    const scope = { distribution: "ubuntu", release: term.line };
    const where = `${name} is in Ubuntu ${term.line} ${component === "main" ? "Main" : "Universe"}.`;
    const claim = (
      suffix: string,
      layer: SupportContextClaim["layer"],
      status: SupportContextClaim["status"],
      condition: string,
      extra: Partial<SupportContextClaim> = {},
    ): SupportContextClaim => ({
      id: `distro.ubuntu.${name}.${series}-${component}-${suffix}`,
      layer,
      purl: `pkg:deb/ubuntu/${name}`,
      vers: `vers:deb/${list.join("|")}`,
      status,
      scope,
      effectiveFrom: term.release,
      conditions: [`${where} ${condition}`],
      sources,
      ...extra,
    });
    const paid = (suffix: string, layer: "managed-service" | "commercial", plan: string, to: string, text: string) =>
      claim(suffix, layer, "supported", text, {
        scope: { ...scope, provider: "ubuntu-pro", plan },
        requiresEntitlement: true,
        effectiveTo: to,
      });
    const esm = component === "main" ? "esm-infra" : "esm-apps";
    return [
      component === "main"
        ? claim(
            "standard",
            "distribution",
            "supported",
            `Standard security maintenance lasts through ${term.standard}.`,
            {
              effectiveTo: term.standard,
            },
          )
        : claim("standard", "distribution", "unsupported", "Standard security maintenance does not cover Universe."),
      paid(
        esm,
        "managed-service",
        esm,
        term.esm,
        `Ubuntu Pro ${esm} covers it through ${term.esm} with an active subscription.`,
      ),
      paid(
        "esm-legacy",
        "commercial",
        "esm-legacy",
        term.legacy,
        `The Ubuntu Pro Legacy add-on covers it through ${term.legacy} with an active subscription.`,
      ),
    ];
  });
}

export async function collect(context: ImporterContext, selection: UbuntuEsmSelection) {
  const today = isoDate(context.now);
  const terms = seriesTerms(await context.fetchText(distroPackageSources.ubuntu.url), selection.series, today);
  const claims: SupportContextClaim[] = [];
  const facts: { key: string; component: string; versions: number }[] = [];
  const unresolved: { key: string; reason: string }[] = [];
  for (const name of selection.packages)
    for (const observation of await observeComponents(context, name, terms)) {
      const key = `pkg:deb/ubuntu/${name}@${observation.series}`;
      const term = terms.find(({ series }) => series === observation.series)!;
      claims.push(...claimsFor(observation, term, today));
      const counts = new Map<string, number>();
      for (const found of observation.versions.values()) {
        const [component] = found;
        if (found.size === 1 && (component === "main" || component === "universe"))
          counts.set(component, (counts.get(component) ?? 0) + 1);
        else unresolved.push({ key, reason: `A build has component ${[...found].join("+") || "unknown"}.` });
      }
      for (const [component, versions] of counts) facts.push({ key, component, versions });
      if (!observation.versions.size) unresolved.push({ key, reason: "No published build in this series." });
    }
  return { claims, facts, unresolved };
}

/** Replaces the generated claims of the selected packages and keeps every other claim. */
export function mergeClaims(
  registry: RegistryV2,
  claims: readonly SupportContextClaim[],
  packages: readonly string[],
): RegistryV2 {
  const purls = new Set(packages.map((name) => `pkg:deb/ubuntu/${name}`));
  const current = registry.supportContext?.claims ?? [];
  const merged = current.filter((claim) => !purls.has(claim.purl));
  // The block keeps its place, so another importer's claims after it are not reordered.
  const at = current.findIndex((claim) => purls.has(claim.purl));
  merged.splice(at < 0 ? merged.length : at, 0, ...claims);
  return { ...registry, supportContext: { ...registry.supportContext, claims: merged } };
}

/** Rewrites only the trailing `supportContext` member, so the hand-formatted rules stay byte for byte. */
export function spliceSupportContext(text: string, registry: RegistryV2) {
  const start = text.indexOf('\n  "supportContext": ');
  if (start < 0) throw new ImporterError(`${REGISTRY_PATH} has no supportContext member.`);
  const block = JSON.stringify(registry.supportContext, null, 2).replaceAll("\n", "\n  ");
  return `${text.slice(0, start)}\n  "supportContext": ${block}\n}\n`;
}

/** Claim content without access dates, so an unchanged refresh writes nothing. */
const facts = (registry: RegistryV2) =>
  JSON.stringify(registry.supportContext?.claims, (key, value: unknown) => (key === "accessedAt" ? undefined : value));

export function coverageReport(
  selection: UbuntuEsmSelection,
  result: Awaited<ReturnType<typeof collect>>,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const covered = new Set(result.facts.map(({ key }) => key));
  const numerator = baseline.eligibleKeys.filter((key) => covered.has(key)).length;
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator,
      denominator: baseline.eligibleKeys.length,
      growth: numerator - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: result.facts,
    claims: result.claims.length,
    unresolved: result.unresolved,
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    // Each claim is derived from the recorded component field; versions with any other value are left out.
    precision: { basis: "recorded Launchpad component_name", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<UbuntuEsmSelection>(SELECTION_PATH);
  const registry = await json<RegistryV2>(REGISTRY_PATH);
  if (values.record) {
    const day = isoDate(new Date());
    const live = await scanCheckpoint(liveContext(), ".cache/ubuntu-esm-depth", day, REQUEST_CAP);
    const recorder = recordingContext(live);
    const fresh = await collect(recorder.context, selection);
    if (facts(mergeClaims(registry, fresh.claims, selection.packages)) === facts(registry)) {
      console.log("Ubuntu support terms are unchanged.");
      return;
    }
    const recording = recorder.recording("ubuntu-esm-depth");
    await writeRecording(RECORDING_PATH, recording);
    selection.capturedAt = recording.recordedAt;
    selection.inputs = (await readRecording(RECORDING_PATH)).responses.map(({ url, body }) => ({
      url,
      accessedAt: recording.recordedAt,
      sha256: sha256(body!),
      pointer: url === distroPackageSources.ubuntu.url ? "/" : "/entries",
    }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording), selection);
  const second = await collect(replayContext(recording), selection);
  const text = await readFile(REGISTRY_PATH, "utf8");
  const merged = mergeClaims(JSON.parse(text) as RegistryV2, first.claims, selection.packages);
  await writeFile(REGISTRY_PATH, spliceSupportContext(text, merged));
  const report = coverageReport(
    selection,
    first,
    await json(BASELINE_PATH),
    JSON.stringify(first) === JSON.stringify(second),
  );
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
