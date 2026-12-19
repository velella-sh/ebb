import { metric } from "../metrics/header.js";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { ENDOFLIFE_API } from "../importers/endoflife.js";

export const fields = ["eol", "support", "extendedSupport"] as const;
export type Field = (typeof fields)[number];

export interface Cycle {
  name: string;
  released: string | null;
  latest: string | null;
  dates: Record<Field, string | null>;
}

export interface Product {
  product: string;
  sha256: string;
  fetchedAt?: string;
  policy: string | null;
  cycles: Cycle[];
}

export interface Snapshot {
  fetchedAt: string;
  products: Product[];
}

export function productIds(aliases: { aliases: { endoflife?: string }[] }): string[] {
  return [...new Set(aliases.aliases.flatMap(({ endoflife }) => (endoflife ? [endoflife] : [])))].sort();
}

export function parseProduct(product: string, bytes: Uint8Array): Product {
  const { result } = JSON.parse(new TextDecoder().decode(bytes)) as {
    result?: {
      name?: string;
      links?: { releasePolicy?: unknown };
      releases?: Array<Record<string, unknown> & { latest?: { name?: unknown } | null }>;
    };
  };
  if (result?.name !== product || !Array.isArray(result.releases)) {
    throw new Error(`Invalid endoflife.date response for ${product}`);
  }
  const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
  const cycles = result.releases.map((release): Cycle => {
    const name = text(release.name);
    if (!name || !/^[a-z0-9][a-z0-9._ ()+\/:-]*$/iu.test(name)) {
      throw new Error(`Invalid release cycle name in ${product}`);
    }
    return {
      name,
      released: text(release.releaseDate),
      latest: text(release.latest?.name),
      dates: { eol: text(release.eolFrom), support: text(release.eoasFrom), extendedSupport: text(release.eoesFrom) },
    };
  });
  if (new Set(cycles.map(({ name }) => name)).size !== cycles.length) {
    throw new Error(`Duplicate release cycles in ${product}`);
  }
  const rawPolicy = text(result.links?.releasePolicy);
  const policy = rawPolicy && /^https:\/\/[^<>|\s]+$/u.test(rawPolicy) ? rawPolicy : null;
  return {
    product,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    policy,
    cycles: cycles.sort((a, b) => a.name.localeCompare(b.name, "en")),
  };
}

export async function fetchProducts(ids: string[]): Promise<Snapshot> {
  const fetchedAt = new Date().toISOString();
  const products: Product[] = [];
  for (const id of ids) {
    const url = `${ENDOFLIFE_API}/${encodeURIComponent(id)}/`;
    const result = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!result.ok) throw new Error(`${url}: HTTP ${result.status}`);
    products.push(parseProduct(id, new Uint8Array(await result.arrayBuffer())));
  }
  return { fetchedAt, products };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2];
  if (!output) throw new Error("Usage: node dist/tools/accuracy/fetch.js <snapshot.json>");
  const mapping = JSON.parse(await readFile("tools/accuracy/mapping.json", "utf8"));
  const snapshot = await fetchProducts(Object.keys(mapping).sort());
  await writeFile(output, `${JSON.stringify(metric(snapshot), null, 2)}\n`);
  for (const { product, cycles } of snapshot.products) console.log(`${product}: ${cycles.length}`);
}
