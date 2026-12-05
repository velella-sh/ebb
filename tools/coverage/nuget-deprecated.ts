import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { validateRegistryV2 } from "../../src/registry.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { alternateVers, deprecatedRanges, nugetVersions } from "../importers/nuget-deprecation.js";
import type { NuGetObservation, NuGetObservationSample, NuGetReason } from "../importers/nuget-deprecation.js";
import { readRecording, replayContext } from "../importers/recording.js";
import { NUGET_TOP_PATH, parseNugetSelection } from "../importers/selection/nuget-top.js";
import type { NuGetSelection } from "../importers/selection/nuget-top.js";

export function nugetCoverage(
  selection: NuGetSelection,
  observations: readonly NuGetObservation[],
  rules: readonly RegistryV2Rule[],
) {
  const byId = new Map(observations.map((observation) => [observation.id.toLowerCase(), observation.ranges]));
  const reasons: Record<NuGetReason, number> = { CriticalBugs: 0, Legacy: 0, Other: 0 };
  let inspected = 0;
  let deprecated = 0;
  let covered = 0;
  let alternates = 0;
  let alternateSuccessors = 0;
  for (const { id } of selection.packages) {
    const ranges = byId.get(id.toLowerCase());
    if (!ranges) continue;
    inspected++;
    if (!ranges.length) continue;
    deprecated++;
    const matches = rules.filter(
      (rule) => rule.purl.toLowerCase() === `pkg:nuget/${id.toLowerCase()}` && rule.event === "deprecated",
    );
    const flags = new Set(ranges.flatMap((range) => range.reasons));
    for (const reason of flags) reasons[reason]++;
    if (
      ranges.every((range) =>
        range.versions.every((version) => matches.some((rule) => versContains(rule.vers, version))),
      )
    ) {
      covered++;
    }
    const stated = ranges.filter((range) => range.alternatePackage);
    if (!stated.length) continue;
    alternates++;
    if (
      stated.every((range) => {
        const expected = range.alternatePackage!;
        const expectedVers = expected.range === undefined ? undefined : alternateVers(expected.range);
        if (expected.range !== undefined && expectedVers === undefined) return false;
        return range.versions.every((version) =>
          matches.some(
            (rule) =>
              versContains(rule.vers, version) &&
              rule.replacements?.some(
                (replacement) =>
                  replacement.kind === "successor" &&
                  replacement.purl.toLowerCase() === `pkg:nuget/${expected.id.toLowerCase()}` &&
                  (expectedVers === undefined || (replacement.vers ?? "vers:nuget/*") === expectedVers),
              ),
          ),
        );
      })
    )
      alternateSuccessors++;
  }
  const complete = selection.packages.length === selection.requested && inspected === selection.requested;
  const top3000 = selection.packages.slice(0, 3_000);
  return {
    selectionDate: selection.date,
    requested: selection.requested,
    selected: selection.packages.length,
    latestDeprecated: selection.packages.filter((entry) => entry.latestDeprecated).length,
    latestHasAlternate: selection.packages.filter((entry) => entry.latestHasAlternate).length,
    top3000LatestDeprecated: top3000.filter((entry) => entry.latestDeprecated).length,
    top3000LatestHasAlternate: top3000.filter((entry) => entry.latestHasAlternate).length,
    observedRegistrations: inspected,
    deprecatedInObservedRegistrations: deprecated,
    coveredInObservedRegistrations: covered,
    alternatesInObservedRegistrations: alternates,
    alternateSuccessorsInObservedRegistrations: alternateSuccessors,
    reasonPackagesInObservedRegistrations: reasons,
    coveragePercent: complete && deprecated ? Math.round((1000 * covered) / deprecated) / 10 : null,
    complete,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const selection = parseNugetSelection(JSON.parse(await readFile(NUGET_TOP_PATH, "utf8")));
  const observations = process.argv[2]
    ? await replayNugetObservations(process.argv[2])
    : await readNugetObservationSample(selection);
  const registry = validateRegistryV2(await readFile("registry/dotnet.json", "utf8"));
  const report = nugetCoverage(selection, observations, registry.rules);
  await writeFile(process.argv[3] ?? "metrics/coverage/nuget-deprecated.json", JSON.stringify(report, null, 2) + "\n");
}

async function readNugetObservationSample(selection: NuGetSelection): Promise<NuGetObservation[]> {
  const path = "metrics/coverage/nuget-deprecated-observations.json";
  const sample = JSON.parse(await readFile(path, "utf8")) as NuGetObservationSample;
  const flagged = selection.packages.filter(({ latestDeprecated }) => latestDeprecated);
  if (
    sample.selectionDate !== selection.date ||
    sample.observations.length !== flagged.length ||
    sample.observations.some(({ id }, index) => id !== flagged[index]?.id)
  ) {
    throw new Error("NuGet observation sample must match the pinned search flags. Refresh it with nuget-audit.");
  }
  return sample.observations;
}

async function replayNugetObservations(path: string): Promise<NuGetObservation[]> {
  const recording = await readRecording(path);
  const context = replayContext(recording);
  return Promise.all(
    recording.responses.flatMap(({ url }) => {
      const match = /^https:\/\/api\.nuget\.org\/v3\/registration5-gz-semver2\/([^/]+)\/index\.json$/u.exec(url);
      const id = match?.[1];
      return id ? [nugetVersions(context, id).then((versions) => ({ id, ranges: deprecatedRanges(versions) }))] : [];
    }),
  );
}
