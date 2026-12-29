import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import type { RegistryV2 } from "../../src/registry.js";

export const shardLimit = 900 * 1024;
export const shardPath = /^registry\/shards\/([a-z0-9-]+)\/\d{2}-[a-z0-9-]+\.json$/u;

function checkSize(path: string, text: string) {
  if (Buffer.byteLength(text) > shardLimit) throw Error("Registry shard exceeds 900 KiB: " + path);
}

export function assemble(name: string, parts: Map<string, string>) {
  let document: RegistryV2 | undefined;
  const ids = new Set<string>();
  const runtimeSupport: NonNullable<RegistryV2["runtimeSupport"]> = [];
  const unmaintained: NonNullable<RegistryV2["unmaintained"]> = [];
  const claims: NonNullable<RegistryV2["supportContext"]>["claims"] = [];
  const statements: NonNullable<RegistryV2["supportStatements"]> = [];
  const fixes: NonNullable<NonNullable<RegistryV2["supportContext"]>["fixes"]> = [];
  for (const [path, text] of [...parts].sort(([a], [b]) => a.localeCompare(b))) {
    checkSize(path, text);
    const {
      rules,
      unmaintained: evidence,
      runtimeSupport: support,
      supportContext,
      supportStatements,
      ...header
    } = JSON.parse(text) as RegistryV2;
    claims.push(...(supportContext?.claims ?? []));
    statements.push(...(supportStatements ?? []));
    fixes.push(...(supportContext?.fixes ?? []));
    document ??= { ...header, rules: [] };
    const { rules: _, ...expected } = document;
    unmaintained.push(...(evidence ?? []));
    runtimeSupport.push(...(support ?? []));
    if (header.ecosystem !== name || header.schemaVersion !== "ebb.registry.v2" || !isDeepStrictEqual(header, expected))
      throw Error("Inconsistent registry header: " + path);
    for (const rule of rules) {
      if (rule.ecosystem !== name || ids.has(rule.id))
        throw Error("Invalid or duplicate rule in " + path + ": " + rule.id);
      ids.add(rule.id);
      document.rules.push(rule);
    }
  }
  if (!document) throw Error("Empty shard directory: " + name);
  if (unmaintained.length) document.unmaintained = unmaintained;
  if (runtimeSupport.length) document.runtimeSupport = runtimeSupport;
  if (claims.length) document.supportContext = { claims, ...(fixes.length && { fixes }) };
  if (statements.length) document.supportStatements = statements;
  return JSON.stringify(document, null, 2) + "\n";
}

function readParts(dir: string) {
  const parts = new Map<string, string>();
  for (const file of readdirSync(dir).sort()) {
    const path = join(dir, file);
    if (!shardPath.test("registry/shards/" + basename(dir) + "/" + file)) throw Error("Invalid shard path: " + path);
    parts.set(path, readFileSync(path, "utf8"));
  }
  return parts;
}

// Only source trees contain shards. The package continues to ship one document per ecosystem.
export function buildRegistries(root: string) {
  const dir = join(root, "registry", "shards");
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const path = join(root, "registry", name + ".json");
    const text = assemble(name, readParts(join(dir, name)));
    if (!existsSync(path) || readFileSync(path, "utf8") !== text) writeFileSync(path, text);
  }
}

export function isSharded(path: string) {
  return existsSync(join(dirname(path), "shards", basename(path, ".json")));
}

// Keep corrections in their original part. Importers append new IDs in public iteration order.
export function writeRegistry(path: string, text: string) {
  const name = basename(path, ".json");
  const dir = join(dirname(path), "shards", name);
  if (existsSync(dir)) {
    const parts = readParts(dir);
    const { rules, unmaintained, runtimeSupport, supportContext, supportStatements, ...header } = JSON.parse(
      text,
    ) as RegistryV2;
    const claimOwners = new Map<string, string>();
    const owners = new Map<string, string>();
    const statementOwners = new Map<string, string>();
    const buckets = new Map<string, RegistryV2["rules"]>();
    const evidenceOwners = new Map<string, string>();
    const evidenceBuckets = new Map<string, NonNullable<RegistryV2["unmaintained"]>>();
    for (const [file, raw] of parts) {
      buckets.set(file, []);
      const part = JSON.parse(raw) as RegistryV2;
      for (const rule of part.rules) owners.set(rule.id, file);
      for (const row of part.unmaintained ?? []) evidenceOwners.set(row.purl, file);
      for (const claim of part.supportContext?.claims ?? []) claimOwners.set(claim.id, file);
      for (const row of part.supportStatements ?? []) statementOwners.set(row.purl, file);
    }
    const last = [...parts.keys()].at(-1)!;
    for (const rule of rules) buckets.get(owners.get(rule.id) ?? last)!.push(rule);
    for (const row of unmaintained ?? []) {
      const owner = evidenceOwners.get(row.purl) ?? last;
      const observations = evidenceBuckets.get(owner) ?? [];
      observations.push(row);
      evidenceBuckets.set(owner, observations);
    }
    // A new claim joins the part that owns rules of the same product, such as `serverless.azure-functions.`.
    const product = (id: string) => id.split(".").slice(0, 2).join(".");
    const productOwners = new Map(Array.from(owners, ([id, file]) => [product(id), file]));
    const claimBuckets = new Map<string, NonNullable<RegistryV2["supportContext"]>["claims"]>();
    for (const claim of supportContext?.claims ?? []) {
      const owner = claimOwners.get(claim.id) ?? productOwners.get(product(claim.id)) ?? last;
      claimBuckets.set(owner, [...(claimBuckets.get(owner) ?? []), claim]);
    }
    const next = new Map<string, string>();
    for (const [file, group] of buckets) {
      const evidence = evidenceBuckets.get(file);
      const claims = claimBuckets.get(file);
      const statements = supportStatements?.filter((row) => (statementOwners.get(row.purl) ?? last) === file);
      next.set(
        file,
        JSON.stringify(
          {
            ...header,
            rules: group,
            ...(evidence && { unmaintained: evidence }),
            ...(file === last && runtimeSupport && { runtimeSupport }),
            ...(statements?.length && { supportStatements: statements }),
            ...(claims && { supportContext: { claims, ...(file === last && { fixes: supportContext?.fixes }) } }),
          },
          null,
          2,
        ) + "\n",
      );
    }
    if (!isDeepStrictEqual(JSON.parse(assemble(name, next)), JSON.parse(text)))
      throw Error("Update would reorder " + path);
    for (const [file, raw] of next) if (parts.get(file) !== raw) writeFileSync(file, raw);
  }
  writeFileSync(path, text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2]!;
  writeRegistry(path, readFileSync(path, "utf8"));
}
