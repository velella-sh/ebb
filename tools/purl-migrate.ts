import { randomUUID } from "node:crypto";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createCanonicalAliases } from "../src/purl-alias-data.js";
import { formatPurl, parsePurl, purlIdentity } from "../src/purl.js";
import { REGISTRY_V2_SCHEMA_VERSION, validateRegistryV2, type RegistryV2Rule } from "../src/registry.js";

export function canonicalByLegacy(): Map<string, string> {
  return new Map(
    Array.from(createCanonicalAliases()).flatMap(([canonical, legacy]) =>
      parsePurl(canonical).type === "generic" ? [] : [[legacy, canonical] as const],
    ),
  );
}

export function rewritePurl(purl: string, aliases: ReadonlyMap<string, string>): string {
  const parsed = parsePurl(purl);
  const target = aliases.get(purlIdentity(parsed));
  if (!target) return purl;
  const { type: _type, namespace: _namespace, name: _name, ...coordinates } = parsed;
  return formatPurl({ ...coordinates, ...parsePurl(target) });
}

export function rewriteRule(rule: RegistryV2Rule, aliases: ReadonlyMap<string, string>): RegistryV2Rule {
  const purl = rewritePurl(rule.purl, aliases);
  if (!rule.replacements) return purl === rule.purl ? rule : { ...rule, purl };
  return {
    ...rule,
    purl,
    replacements: rule.replacements.map((replacement) => ({
      ...replacement,
      purl: rewritePurl(replacement.purl, aliases),
    })),
  };
}

export async function migrateRegistry(directory: string): Promise<number> {
  const aliases = canonicalByLegacy();
  const documents = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const path = join(directory, entry.name);
    const original = JSON.parse(await readFile(path, "utf8")) as { schemaVersion?: string };
    if (original.schemaVersion !== REGISTRY_V2_SCHEMA_VERSION) continue;
    documents.push({ path, data: validateRegistryV2(original) });
  }
  if (!documents.length) throw new Error(`No rule registries in ${directory}.`);

  const stored = new Set(documents.flatMap(({ data }) => data.rules.map(({ purl }) => purl)));
  for (const [legacy, canonical] of aliases) {
    if (stored.has(legacy) && stored.has(canonical)) {
      throw new Error(`Both ${legacy} and ${canonical} are stored. Resolve exact-key precedence before migrating.`);
    }
  }

  let changed = 0;
  const outputs = [];
  for (const { path, data } of documents) {
    const rules = data.rules.map((rule) => {
      const updated = rewriteRule(rule, aliases);
      if (JSON.stringify(updated) !== JSON.stringify(rule)) changed += 1;
      return updated;
    });
    const output = { ...data, rules };
    validateRegistryV2(output);
    if (JSON.stringify(output) !== JSON.stringify(data)) outputs.push({ path, output });
  }

  for (const { path, output } of outputs) {
    const temporary = `${path}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, `${JSON.stringify(output, null, 2)}\n`, { flag: "wx" });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  return changed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: node dist/tools/purl-migrate.js <registry-directory>");
    console.log(`Rewrote ${await migrateRegistry(process.argv[2]!)} rules.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
