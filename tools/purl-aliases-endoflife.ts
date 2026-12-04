import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isIsoDate } from "../src/registry.js";
import { ENDOFLIFE_API } from "./importers/endoflife.js";
import { liveContext } from "./importers/run.js";
import { fetchJson, type ImporterContext } from "./importers/types.js";
import { canonicalRepositories, readRepositoryReviews } from "./purl-audit.js";
import { registryRules } from "./rule-cases.js";

type Product = { name?: string; identifiers?: { type?: string; id?: string }[] };
type Products = { result: Product[] };
type AliasEntry = {
  purl: string;
  canonical?: string;
  cpe: string[];
  source: string;
  endoflife?: string;
  endoflifeSource?: string;
  checkedAt: string;
};

export async function collectAliasIdentifiers(context: ImporterContext, keys: ReadonlySet<string>) {
  const { result } = await fetchJson<Products>(context, `${ENDOFLIFE_API}/full`);
  const matches = new Map<string, { endoflife: string; cpe: string[]; source: string }[]>();
  for (const { name, identifiers = [] } of result) {
    if (!name || !/^[a-z0-9][a-z0-9.-]*$/u.test(name)) continue;
    const cpe = [
      ...new Set(identifiers.flatMap(({ type, id }) => (type === "cpe" && id?.startsWith("cpe:") ? [id] : []))),
    ].sort();
    for (const { type, id } of identifiers) {
      if (type !== "purl" || !id || !keys.has(id)) continue;
      const entries = matches.get(id) ?? [];
      if (!entries.some(({ endoflife }) => endoflife === name)) {
        entries.push({ endoflife: name, cpe, source: `${ENDOFLIFE_API}/${name}/` });
        matches.set(id, entries);
      }
    }
  }
  return new Map(
    [...matches].flatMap(([purl, entries]) => (entries.length === 1 ? [[purl, entries[0]!] as const] : [])),
  );
}

async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      "canonical-only": { type: "boolean" },
      "checked-at": { type: "string" },
      output: { type: "string" },
      "runtime-output": { type: "string" },
    },
  });
  const date = values["checked-at"] ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(date)) throw new Error("--checked-at must be a calendar date (YYYY-MM-DD).");
  const root = process.cwd();
  const rules = await registryRules(root);
  const keys = new Set(rules.map(({ purl }) => purl));
  const canonicalByPurl = new Map(
    [...canonicalRepositories(readRepositoryReviews(root))]
      .filter(([purl]) => keys.has(purl))
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  let aliases: AliasEntry[];
  if (values["canonical-only"]) {
    if (values.input) throw new Error("--canonical-only reads the existing registry/aliases.json.");
    const existing = JSON.parse(await readFile("registry/aliases.json", "utf8")) as { aliases: AliasEntry[] };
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
    const identifiers = await collectAliasIdentifiers(
      context,
      new Set([...keys, ...[...canonicalByPurl.values()].map(({ canonical }) => canonical)]),
    );
    aliases = [...keys].sort().flatMap((purl) => {
      const canonical = canonicalByPurl.get(purl);
      const legacyEntry = identifiers.get(purl);
      const canonicalEntry = canonical && identifiers.get(canonical.canonical);
      const entry =
        legacyEntry && canonicalEntry && legacyEntry.endoflife !== canonicalEntry.endoflife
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
          checkedAt: date,
        },
      ];
    });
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
