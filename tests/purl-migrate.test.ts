import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCanonicalAliases } from "../src/purl-alias-data.js";
import { createEbb } from "../src/create.js";
import type { RegistryV2Rule } from "../src/registry.js";
import { canonicalByLegacy, migrateRegistry, rewritePurl, rewriteRule } from "../tools/purl/purl-migrate.js";
import { matchingRules, readCases, registryRules } from "../tools/rules/rule-cases.js";

type Instance = ReturnType<typeof createEbb>;
const legacyByCanonical = createCanonicalAliases();

// Fold the stored-key change back through the reviewed pairs so all other returned fields are compared.
function stableCheck(ebb: Instance, purl: string, version: string, date?: string) {
  try {
    const result = ebb.check(purl, version, date);
    return {
      ...result,
      matches: result.matches.map(({ matchedVia: _alias, replacements, ...match }) => ({
        ...match,
        ...(replacements
          ? {
              replacements: replacements.map((replacement) => ({
                ...replacement,
                purl: rewritePurl(replacement.purl, legacyByCanonical),
              })),
            }
          : {}),
      })),
    };
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { error: error.name, message: error.message };
  }
}

function stableReplacement(ebb: Instance, purl: string, version: string) {
  try {
    const replacement = ebb.replacementFor(purl, version);
    return replacement?.startsWith("pkg:") ? rewritePurl(replacement, legacyByCanonical) : replacement;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return { error: error.name, message: error.message };
  }
}

function assertEquivalent(before: Instance, after: Instance, purl: string, version: string, date?: string) {
  const label = `${purl}@${version}`;
  assert.deepEqual(stableCheck(after, purl, version, date), stableCheck(before, purl, version, date), label);
  assert.deepEqual(
    after.rulesFor(purl).map((rule) => rewriteRule(rule, legacyByCanonical)),
    before.rulesFor(purl).map((rule) => rewriteRule(rule, legacyByCanonical)),
    label,
  );
  assert.deepEqual(stableReplacement(after, purl, version), stableReplacement(before, purl, version), label);
}

test("a temporary stored-key switch preserves case and conformance lookups", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-purl-migration-"));
  try {
    const directory = join(root, "registry");
    await cp("registry", directory, { recursive: true });
    // The repository already stores canonical keys, so rebuild the legacy form of the registry to migrate.
    for (const name of await readdir(directory)) {
      if (!name.endsWith(".json")) continue;
      const path = join(directory, name);
      const text = await readFile(path, "utf8");
      if (!text.includes('"schemaVersion": "ebb.registry.v2"') && !text.includes('"schemaVersion":"ebb.registry.v2"'))
        continue;
      await writeFile(
        path,
        text.replace(/("purl": ")(pkg:github\/[^"]*)(")/gu, (_, open, purl, close) => {
          return open + rewritePurl(purl, legacyByCanonical) + close;
        }),
      );
    }
    const originalRules = await registryRules(process.cwd());
    const changes = await migrateRegistry(directory);
    assert.ok(changes > 0);
    assert.equal(await migrateRegistry(directory), 0);
    const migratedRules = await registryRules(root);
    assert.equal(migratedRules.length, originalRules.length);
    const before = createEbb({ ecosystems: [originalRules] });
    const after = createEbb({ ecosystems: [migratedRules] });
    const aliases = canonicalByLegacy();
    let compared = 0;

    for (const cases of (await readCases(process.cwd())).values()) {
      for (const { purl, version, scope, rules } of cases) {
        const migratedPurl = rewritePurl(purl, aliases);
        // Only GitHub keys were rebuilt above, so every other case sees identical rules in both instances.
        if (migratedPurl === purl && !purl.startsWith("pkg:github/")) continue;
        compared += 1;
        assert.deepEqual(
          matchingRules(migratedRules, migratedPurl, version, scope),
          [...rules].sort((a, b) => a.localeCompare(b)),
        );
        assertEquivalent(before, after, purl, version);
        if (migratedPurl !== purl) assertEquivalent(before, after, migratedPurl, version);
      }
    }

    assert.ok(compared > 0);

    for (const name of (await readdir("conformance/vectors")).sort()) {
      if (!name.endsWith(".json")) continue;
      const vectors: unknown = JSON.parse(await readFile(join("conformance/vectors", name), "utf8"));
      if (!Array.isArray(vectors)) continue;
      for (const vector of vectors as Array<{
        query?: { purl: string; version: string; asOf?: string };
        rules?: RegistryV2Rule[];
      }>) {
        if (!vector.query || !vector.rules) continue;
        const { purl, version, asOf } = vector.query;
        assertEquivalent(before, after, purl, version, asOf);

        // A vector may deliberately store both keys to exercise direct-match precedence.
        const stored = new Set(vector.rules.map((rule) => rule.purl));
        const fixtureAliases = new Map([...aliases].filter(([, canonical]) => !stored.has(canonical)));
        const migrated = vector.rules.map((rule) => rewriteRule(rule, fixtureAliases));
        const originalFixture = createEbb({ ecosystems: [vector.rules] });
        const migratedFixture = createEbb({ ecosystems: [migrated] });
        assertEquivalent(originalFixture, migratedFixture, purl, version, asOf);
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
