import { fetchJson, type Importer } from "./types.js";

export const rustSecUrl = (id: string) => `https://api.osv.dev/v1/vulns/${encodeURIComponent(id)}`;

type Advisory = {
  id?: unknown;
  withdrawn?: unknown;
  affected?: {
    package?: { name?: unknown; ecosystem?: unknown };
    ranges?: { type?: unknown; events?: { introduced?: unknown }[] }[];
    database_specific?: { informational?: unknown };
  }[];
};

export function rustSecUnmaintained(advisory: Advisory, id: string, name: string): boolean {
  if (!/^RUSTSEC-\d{4}-\d{4,}$/.test(id) || advisory.id !== id || advisory.withdrawn !== undefined) return false;
  return (
    Array.isArray(advisory.affected) &&
    advisory.affected.some((entry) => {
      const range = entry?.ranges?.[0];
      const introduced = range?.events?.[0]?.introduced;
      return (
        entry?.package?.name === name &&
        entry.package.ecosystem === "crates.io" &&
        entry.database_specific?.informational === "unmaintained" &&
        entry.ranges?.length === 1 &&
        range?.type === "SEMVER" &&
        range.events?.length === 1 &&
        (introduced === "0" || introduced === "0.0.0-0")
      );
    })
  );
}

// Reviewed RustSec lifecycle advisory IDs. Other RustSec advisories can describe vulnerabilities without
// indicating that a crate is unmaintained.
const candidates = [{ name: "failure", id: "RUSTSEC-2020-0036" }] as const;

export const rustSecImporter: Importer = {
  id: "rustsec",
  ecosystem: "rust",
  description: "Reviewed RustSec advisories marking entire crates unmaintained",
  sources: candidates.map(({ id }) => ({ title: id, url: rustSecUrl(id) })),
  async import(context) {
    const rules = [];
    const notes = [];
    for (const { id, name } of candidates) {
      const url = rustSecUrl(id);
      const advisory = await fetchJson<Advisory>(context, url, { redirect: "error", accept: "application/json" });
      if (!rustSecUnmaintained(advisory, id, name)) {
        notes.push(`${id} does not mark every version of ${name} unmaintained.`);
        continue;
      }
      rules.push({
        id: `rust.crate.${name}.unmaintained`,
        ecosystem: "rust",
        purl: `pkg:cargo/${name}`,
        vers: "vers:cargo/*",
        event: "deprecated" as const,
        title: `${name} is unmaintained`,
        summary: `RustSec advisory ${id} marks the ${name} crate as unmaintained.`,
        severity: "medium" as const,
        sources: [{ title: `RustSec advisory ${id} (OSV response)`, url }],
      });
    }
    return { rules, notes };
  },
};
