import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { isoDate } from "../canonical.js";
import { NUGET_PACKAGE_ID } from "../nuget-deprecation.js";
import { fetchJson } from "../types.js";
import type { ImporterContext } from "../types.js";

export const NUGET_TOP_PATH = "tools/importers/selection/nuget-top.json";
export const NUGET_TOP_COUNT = 5_000;
// The public NuGet search API permits skip <= 3,000 and take <= 1,000.
const NUGET_SEARCH_COUNT = 4_000;

export interface NuGetSearchPackage {
  id: string;
  totalDownloads: number;
  latestDeprecated?: true;
  latestHasAlternate?: true;
}

function compareRank(a: NuGetSearchPackage, b: NuGetSearchPackage): number {
  return b.totalDownloads - a.totalDownloads || a.id.toLowerCase().localeCompare(b.id.toLowerCase(), "en");
}

export interface NuGetSelection {
  date: string;
  requested: number;
  packages: NuGetSearchPackage[];
}

/** NuGet search is paginated in service order. Rank the unique returned IDs by their reported downloads. */
export async function nugetSelection(
  context: ImporterContext,
  pageSize = 1_000,
  pageCount = 5,
): Promise<NuGetSelection> {
  const byId = new Map<string, NuGetSearchPackage>();
  for (let page = 0; page < pageCount; page++) {
    const url = `https://azuresearch-usnc.nuget.org/query?q=&take=${pageSize}&skip=${page * pageSize}&prerelease=false&semVerLevel=2.0.0`;
    const result = await fetchJson<{ data?: { id?: unknown; totalDownloads?: unknown; deprecation?: unknown }[] }>(
      context,
      url,
      { redirect: "error" },
    );
    if (!Array.isArray(result.data)) throw new Error(`Invalid NuGet search page: ${url}`);
    for (const { id, totalDownloads, deprecation } of result.data) {
      if (
        typeof id !== "string" ||
        !NUGET_PACKAGE_ID.test(id) ||
        typeof totalDownloads !== "number" ||
        !Number.isSafeInteger(totalDownloads) ||
        totalDownloads < 0
      ) {
        throw new Error(`Invalid package or download count from ${url}`);
      }
      const key = id.toLowerCase();
      const prior = byId.get(key);
      if (prior && prior.totalDownloads >= totalDownloads) continue;
      const notice =
        typeof deprecation === "object" && deprecation !== null
          ? (deprecation as { alternatePackage?: { id?: unknown } })
          : undefined;
      byId.set(key, {
        id,
        totalDownloads,
        ...(notice ? { latestDeprecated: true } : {}),
        ...(typeof notice?.alternatePackage?.id === "string" ? { latestHasAlternate: true } : {}),
      });
    }
  }
  return {
    date: isoDate(context.now),
    requested: pageSize * pageCount,
    packages: [...byId.values()].sort(compareRank),
  };
}

export function parseNugetSelection(value: unknown): NuGetSelection {
  const snapshot = value as Partial<NuGetSelection> | null;
  if (
    !snapshot ||
    typeof snapshot.date !== "string" ||
    !isIsoDate(snapshot.date) ||
    snapshot.requested !== NUGET_TOP_COUNT ||
    !Array.isArray(snapshot.packages)
  ) {
    throw new Error("Invalid NuGet ranking snapshot.");
  }
  const names = new Set<string>();
  let previous: NuGetSearchPackage | undefined;
  for (const entry of snapshot.packages) {
    if (
      !entry ||
      typeof entry.id !== "string" ||
      !NUGET_PACKAGE_ID.test(entry.id) ||
      !Number.isSafeInteger(entry.totalDownloads) ||
      entry.totalDownloads < 0 ||
      (entry.latestDeprecated !== undefined && entry.latestDeprecated !== true) ||
      (entry.latestHasAlternate !== undefined && (entry.latestHasAlternate !== true || !entry.latestDeprecated)) ||
      names.has(entry.id.toLowerCase()) ||
      (previous && compareRank(previous, entry) > 0)
    ) {
      throw new Error("Invalid, duplicate or out-of-order NuGet ranking entry.");
    }
    names.add(entry.id.toLowerCase());
    previous = entry;
  }
  if (names.size > NUGET_TOP_COUNT) throw new Error("NuGet ranking has too many packages.");
  return snapshot as NuGetSelection;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { liveContext } = await import("../run.js");
  const selection = await nugetSelection(liveContext(), 1_000, NUGET_SEARCH_COUNT / 1_000);
  if (selection.packages.length !== NUGET_SEARCH_COUNT) {
    throw new Error(
      `NuGet returned only ${selection.packages.length} distinct results of ${NUGET_SEARCH_COUNT} accessible results. The prior selection is unchanged.`,
    );
  }
  await writeFile(
    process.argv[2] ?? NUGET_TOP_PATH,
    JSON.stringify({ ...selection, requested: NUGET_TOP_COUNT }, null, 2) + "\n",
  );
}
