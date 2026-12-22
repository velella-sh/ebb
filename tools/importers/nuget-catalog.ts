import { nugetDeprecationImporterFor } from "./dotnet-2.js";
import { NUGET_PACKAGE_ID } from "./nuget-deprecation.js";
import { fetchJson, ImporterError, type Importer, type ImporterContext } from "./types.js";

export const NUGET_CATALOG_URL = "https://api.nuget.org/v3/catalog0/index.json";
export const NUGET_DOWNLOAD_FLOOR = 10_000;
// The existing ranked importer remains the historical baseline. The catalog scan starts at this onboarding boundary.
export const NUGET_BOOTSTRAP_CURSOR = "2026-12-08T00:00:00Z";
const MAX_PAGES = 128;

export interface NugetCatalogState {
  cursor: string;
  packages: string[];
}

interface CatalogEntry {
  "@id": string;
  commitTimeStamp: string;
  "nuget:id"?: string;
}

function catalogTimestamp(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,7}))?Z$/u.exec(value);
  if (!match || !Number.isFinite(Date.parse(value)))
    throw new ImporterError(`Invalid NuGet commit timestamp: ${value}`);
  return `${match[1]}.${(match[2] ?? "").padEnd(7, "0")}Z`;
}

export async function nugetCatalogPackages(context: ImporterContext, after: string, limit = MAX_PAGES) {
  const cursor = catalogTimestamp(after);
  const index = await fetchJson<{ items?: CatalogEntry[] }>(context, NUGET_CATALOG_URL, { redirect: "error" });
  if (!Array.isArray(index.items)) throw new ImporterError("NuGet catalog has no page index.");
  const pages = index.items
    .map((page) => ({ url: page["@id"], date: catalogTimestamp(page.commitTimeStamp) }))
    .filter(({ date }) => date > cursor)
    .sort((a, b) => a.date.localeCompare(b.date) || a.url.localeCompare(b.url));
  // Process all pages tied at the boundary, even when one commit spans several pages.
  const through = pages[limit - 1]?.date ?? pages.at(-1)?.date ?? cursor;
  const ids = new Map<string, string>();
  let pageCount = 0;
  let observed = cursor;
  for (const { url } of pages.filter(({ date }) => date <= through)) {
    if (!/^https:\/\/api\.nuget\.org\/v3\/catalog0\/page\d+\.json$/u.test(url))
      throw new ImporterError(`Unexpected NuGet catalog page URL: ${url}`);
    const page = await fetchJson<{ items?: CatalogEntry[] }>(context, url, { redirect: "error" });
    if (!Array.isArray(page.items)) throw new ImporterError(`NuGet catalog page has no items: ${url}`);
    pageCount++;
    for (const entry of page.items) {
      const timestamp = catalogTimestamp(entry.commitTimeStamp);
      if (timestamp <= cursor || timestamp > through) continue;
      const id = entry["nuget:id"];
      if (!id || !NUGET_PACKAGE_ID.test(id)) throw new ImporterError(`Invalid NuGet package ID in ${url}`);
      ids.set(id.toLowerCase(), id);
      if (timestamp > observed) observed = timestamp;
    }
  }
  return { cursor: observed, ids: [...ids.values()].sort(), pageCount };
}

export async function nugetDownloads(context: ImporterContext, id: string): Promise<number> {
  const query = new URLSearchParams({ q: `packageid:${id}`, take: "20", prerelease: "true", semVerLevel: "2.0.0" });
  const result = await fetchJson<{ data?: { id?: string; totalDownloads?: number }[] }>(
    context,
    `https://azuresearch-usnc.nuget.org/query?${query}`,
    { redirect: "error" },
  );
  if (!Array.isArray(result.data)) throw new ImporterError(`Invalid NuGet download response: ${id}`);
  const entry = result.data.find((item) => item.id?.toLowerCase() === id.toLowerCase());
  if (!entry) return 0;
  const total = entry.totalDownloads;
  if (total === undefined || !Number.isSafeInteger(total) || total < 0)
    throw new ImporterError(`Invalid NuGet download count: ${id}`);
  return total;
}

export function nugetCatalogImporter(
  state: NugetCatalogState,
  selected: (state: NugetCatalogState) => void,
  limit = MAX_PAGES,
): Importer {
  const base = nugetDeprecationImporterFor([]);
  return {
    ...base,
    sources: [...base.sources, { url: NUGET_CATALOG_URL, title: "NuGet catalog" }],
    async import(context) {
      const { ids, cursor, pageCount } = await nugetCatalogPackages(context, state.cursor, limit);
      const candidates = [...new Map([...state.packages, ...ids].map((id) => [id.toLowerCase(), id])).values()];
      const output = await nugetDeprecationImporterFor(candidates, [], [], true).import(context);
      const flagged = [...new Set(output.rules.map(({ purl }) => purl.slice("pkg:nuget/".length)))];
      const accepted = new Set<string>();
      for (const id of flagged) {
        if ((await nugetDownloads(context, id)) >= NUGET_DOWNLOAD_FLOOR) accepted.add(`pkg:nuget/${id}`);
      }
      const rules = output.rules.filter(({ purl }) => accepted.has(purl));
      // Reconsider every flagged identity, including those that may cross the floor on a future run.
      selected({ cursor, packages: flagged });
      return {
        rules,
        observedPurls: output.observedPurls?.filter((purl) => !flagged.includes(purl.slice("pkg:nuget/".length))) ?? [],
        notes: [
          `Catalog through ${cursor}: ${pageCount} pages, ${ids.length} changed packages, ${flagged.length} deprecated packages of which ${accepted.size} meet the ${NUGET_DOWNLOAD_FLOOR} download floor.`,
          ...output.notes,
        ],
      };
    },
  };
}
