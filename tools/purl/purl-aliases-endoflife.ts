import { readFile, writeFile } from "node:fs/promises";
import { canonicalByLegacy } from "../importers/canonical.js";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { PurlError, purlIdentity } from "../../src/purl.js";
import { isIsoDate } from "../../src/registry.js";
import { ENDOFLIFE_API } from "../importers/endoflife.js";
import { liveContext } from "../importers/run.js";
import { fetchJson, type ImporterContext } from "../importers/types.js";
import { canonicalRepositories, readRepositoryReviews } from "./purl-audit.js";
import { registryRules } from "../rules/rule-cases.js";

export type Product = { name: string; identifiers: { type: string; id: string }[] };
export type Products = { checkedAt?: string; result: Product[] };
export type AliasEntry = {
  purl: string;
  canonical?: string;
  cpe: string[];
  source: string;
  endoflife?: string;
  endoflifeSource?: string;
  checkedAt: string;
};
type ProductMatch = { endoflife: string; cpe: string[]; source: string };
export const PRODUCTS_URL = `${ENDOFLIFE_API}/full`;

function isIdentifier(value: unknown): value is Product["identifiers"][number] {
  return (
    !!value &&
    typeof value === "object" &&
    "type" in value &&
    typeof value.type === "string" &&
    "id" in value &&
    typeof value.id === "string"
  );
}

export function readProducts(value: unknown): Product[] {
  if (
    !value ||
    typeof value !== "object" ||
    !("result" in value) ||
    !Array.isArray(value.result) ||
    value.result.length === 0
  ) {
    throw new Error("Expected a non-empty endoflife.date products response.");
  }
  return value.result.map((product) => {
    if (
      !product ||
      typeof product.name !== "string" ||
      !/^[a-z0-9][a-z0-9.-]*$/u.test(product.name) ||
      !Array.isArray(product.identifiers) ||
      !product.identifiers.every(isIdentifier)
    ) {
      throw new Error("Invalid product or identifier in endoflife.date products response.");
    }
    const { name, identifiers } = product as Product;
    return {
      name,
      identifiers: identifiers
        .filter(({ type }) => type === "cpe" || type === "purl")
        .map(({ type, id }) => ({ type, id })),
    };
  });
}

function publishedIdentity(id: string): string | undefined {
  try {
    return purlIdentity(id);
  } catch (error) {
    if (error instanceof PurlError) return undefined;
    throw error;
  }
}

export function matchIdentifiers(products: readonly Product[], keys: ReadonlySet<string>) {
  const identities = new Set([...keys].map(purlIdentity));
  const matches = new Map<string, Map<string, ProductMatch>>();
  for (const { name, identifiers } of products) {
    const cpe = [
      ...new Set(identifiers.flatMap(({ type, id }) => (type === "cpe" && /^cpe:(?:\/|2\.3:)/u.test(id) ? [id] : []))),
    ].sort();
    for (const { type, id } of identifiers) {
      if (type !== "purl") continue;
      const identity = publishedIdentity(id);
      if (!identity) continue;
      const entries = matches.get(identity) ?? new Map<string, ProductMatch>();
      entries.set(name, { endoflife: name, cpe, source: `${ENDOFLIFE_API}/${name}/` });
      matches.set(identity, entries);
    }
  }

  const ambiguous = new Map<string, string[]>();
  const unique = new Map<string, ProductMatch>();
  for (const [identity, entries] of matches) {
    if (entries.size > 1) ambiguous.set(identity, [...entries.keys()].sort());
    else if (identities.has(identity)) unique.set(identity, [...entries.values()][0]!);
  }
  return { unique, ambiguous };
}

export async function collectAliasIdentifiers(context: ImporterContext, keys: ReadonlySet<string>) {
  const products = readProducts(await fetchJson<unknown>(context, PRODUCTS_URL));
  return matchIdentifiers(products, keys).unique;
}

export function mergePublishedIdentifiers(
  products: readonly Product[],
  keys: ReadonlySet<string>,
  canonicalByPurl: ReadonlyMap<string, { canonical: string; source: string }>,
  existing: readonly AliasEntry[],
  checkedAt: string,
) {
  const { unique, ambiguous } = matchIdentifiers(
    products,
    new Set([...keys, ...[...canonicalByPurl.values()].map(({ canonical }) => canonical)]),
  );
  const notes = [...ambiguous]
    .sort(([a], [b]) => (a < b ? -1 : Number(a > b)))
    .map(([identity, names]) => `Ambiguous ${identity}: ${names.join(", ")}`);
  const aliases = [...keys].sort().flatMap((purl): AliasEntry[] => {
    const canonical = canonicalByPurl.get(purl);
    const legacyIdentity = purlIdentity(purl);
    const canonicalIdentity = canonical && purlIdentity(canonical.canonical);
    const legacyEntry = unique.get(legacyIdentity);
    const canonicalEntry = canonicalIdentity ? unique.get(canonicalIdentity) : undefined;
    const conflict = legacyEntry && canonicalEntry && legacyEntry.endoflife !== canonicalEntry.endoflife;
    if (conflict) {
      notes.push(
        `Ambiguous ${purl} and ${canonical!.canonical}: ${legacyEntry.endoflife}, ${canonicalEntry.endoflife}`,
      );
    }
    const entry =
      conflict || ambiguous.has(legacyIdentity) || (canonicalIdentity && ambiguous.has(canonicalIdentity))
        ? undefined
        : (legacyEntry ?? canonicalEntry);
    if (!canonical && !entry) return [];
    return [
      {
        purl,
        ...(canonical ? { canonical: canonical.canonical } : {}),
        cpe: entry?.cpe ?? [],
        ...(entry ? { endoflife: entry.endoflife } : {}),
        source: canonical?.source ?? entry!.source,
        ...(canonical && entry ? { endoflifeSource: entry.source } : {}),
        checkedAt,
      },
    ];
  });
  const retained = new Map(aliases.map(({ purl, endoflife }) => [purl, endoflife]));
  for (const { purl, endoflife } of existing) {
    if (endoflife && retained.get(purl) !== endoflife) notes.push(`Removed ${purl}: ${endoflife}`);
  }
  return { aliases, notes };
}

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      "canonical-only": { type: "boolean" },
      "checked-at": { type: "string" },
      output: { type: "string" },
      "runtime-output": { type: "string" },
      "products-output": { type: "string" },
    },
  });
  const date = values["checked-at"] ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(date)) throw new Error("--checked-at must be a calendar date (YYYY-MM-DD).");
  const root = process.cwd();
  const rules = await registryRules(root);
  const keys = new Set(rules.map(({ purl }) => purl));
  // Legacy keys keep resolving through the table until 1.0, even when only the canonical key is stored.
  const aliasKeys = new Set(keys);
  for (const [legacy, canonical] of canonicalByLegacy()) if (keys.has(canonical)) aliasKeys.add(legacy);
  const canonicalByPurl = new Map(
    [...canonicalRepositories(readRepositoryReviews(root))]
      .filter(([purl]) => aliasKeys.has(purl))
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  const existing = JSON.parse(await readFile("registry/aliases.json", "utf8")) as { aliases: AliasEntry[] };
  let aliases: AliasEntry[];
  if (values["canonical-only"]) {
    if (values.input || values["products-output"]) {
      throw new Error("--canonical-only reads the existing registry/aliases.json.");
    }
    const merged = new Map(existing.aliases.map((row) => [row.purl, row]));
    for (const [purl, { canonical, source }] of canonicalByPurl) {
      const row = merged.get(purl);
      if (row?.canonical === canonical) continue;
      merged.set(purl, {
        purl,
        canonical,
        cpe: row?.cpe ?? [],
        ...(row?.endoflife ? { endoflife: row.endoflife } : {}),
        source,
        ...(row?.endoflife ? { endoflifeSource: row.endoflifeSource ?? row.source } : {}),
        checkedAt: row?.checkedAt ?? date,
      });
    }
    aliases = [...merged.values()].sort((a, b) => (a.purl < b.purl ? -1 : Number(a.purl > b.purl)));
  } else {
    const context = values.input
      ? { now: new Date(date), fetchText: () => readFile(values.input!, "utf8") }
      : liveContext(new Date(date));
    const products = readProducts(await fetchJson<unknown>(context, PRODUCTS_URL));
    const merged = mergePublishedIdentifiers(products, aliasKeys, canonicalByPurl, existing.aliases, date);
    aliases = merged.aliases;
    merged.notes.forEach((note) => console.error(note));
    if (values["products-output"]) {
      const byName = (a: Product, b: Product) => (a.name < b.name ? -1 : Number(a.name > b.name));
      const snapshot: Products = {
        checkedAt: date,
        result: products.filter(({ identifiers }) => identifiers.some(({ type }) => type === "purl")).sort(byName),
      };
      await writeFile(values["products-output"], `${JSON.stringify(snapshot, null, 2)}\n`);
    }
  }
  const serialized = `${JSON.stringify({ schemaVersion: "ebb.aliases.v1", aliases }, null, 2)}\n`;
  if (values.output) await writeFile(values.output, serialized);
  else process.stdout.write(serialized);
  if (values["runtime-output"]) {
    const pairs = [...canonicalByPurl].map(
      ([purl, { canonical }]) => `    [${JSON.stringify(canonical)}, ${JSON.stringify(purl)}],`,
    );
    await writeFile(
      values["runtime-output"],
      [
        "// Runtime subset of registry/aliases.json. The alias conformance test checks both copies.",
        "export function createCanonicalAliases(): ReadonlyMap<string, string> {",
        "  return new Map([",
        ...pairs,
        "  ]);",
        "}",
        "",
      ].join("\n"),
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
