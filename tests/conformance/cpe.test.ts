import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cpeAliases } from "../../src/cpe-alias-data.js";
import { cpeFields, resolveCpe } from "../../src/cpe.js";
import { purlIdentity } from "../../src/purl.js";
import { isIsoDate } from "../../src/registry.js";
import { registryRules } from "../../tools/rules/rule-cases.js";
import { readProducts } from "../../tools/purl/purl-aliases-endoflife.js";

function readJson(path: string) {
  return JSON.parse(readFileSync(path, "utf8"));
}

test("reviewed CPE aliases agree with the catalog, rule identities and offline table", async () => {
  const { aliases } = readJson("registry/tables/cpe-aliases.json") as {
    aliases: { cpe: string; purl: string; catalogProduct: string; source: { url: string; accessedAt: string } }[];
  };
  assert.deepEqual(
    cpeAliases,
    aliases.map(({ cpe, purl }) => [cpe, purl]),
  );
  const rules = await registryRules(".");
  const stored = new Set(rules.map(({ purl }) => purl));
  const productCatalog = readJson("tools/coverage/endoflife-products.json");
  const products = readProducts(productCatalog);
  const { aliases: purlAliases } = readJson("registry/aliases.json") as {
    aliases: { purl: string; canonical?: string }[];
  };
  const identities = new Set([...stored].map(purlIdentity));
  for (const { purl, canonical } of purlAliases) {
    if (canonical && stored.has(canonical)) identities.add(purlIdentity(purl));
  }
  const candidates = products.filter(
    ({ identifiers }) =>
      identifiers.some(({ type, id }) => type === "cpe" && id.startsWith("cpe:2.3:")) &&
      identifiers.some(({ type, id }) => type === "purl" && identities.has(purlIdentity(id))),
  );
  const inventory = readJson("metrics/coverage/cpe-input.json");
  assert.equal(inventory.catalogCheckedAt, productCatalog.checkedAt);
  assert.equal(inventory.catalogProducts, products.length);
  assert.equal(inventory.candidateProducts, inventory.items.length);
  assert.deepEqual(
    inventory.items.map(({ product }: { product: string }) => product),
    candidates.map(({ name }) => name),
  );
  assert.equal(inventory.mappedProducts, aliases.length);
  const mapped = new Map(
    (inventory.items as { product: string; purl?: string; status: string }[])
      .filter(({ status }) => status === "mapped")
      .map(({ product, purl }) => [product, purl]),
  );
  assert.equal(mapped.size, aliases.length);
  const selectors = new Set<string>();
  for (const { cpe, purl, catalogProduct, source } of aliases) {
    const fields = cpeFields(cpe);
    assert.ok(fields, cpe);
    const selector = fields.slice(0, 3).join(":").toLowerCase();
    assert.ok(!selectors.has(selector), cpe);
    selectors.add(selector);
    assert.ok(source.url.match(/^https:\/\/nvd\.nist\.gov\/products\/cpe\/detail\/[\da-f-]{36}$/));
    assert.ok(isIsoDate(source.accessedAt));
    assert.ok(stored.has(purl), purl);
    assert.equal(mapped.get(catalogProduct), purl);
    assert.ok(
      candidates
        .find(({ name }) => name === catalogProduct)
        ?.identifiers.some(({ type, id }) => type === "cpe" && id === `cpe:2.3:${selector}`),
    );
    assert.equal(resolveCpe(cpe).purl, purl);
  }
});

test("CPE 2.3 resolution follows the shared reader vectors", () => {
  const vectors = readJson("conformance/vectors/cpe.json") as {
    id: string;
    cpe: string;
    expected: { purl?: string; version?: string; matchedRuleIds?: string[] };
  }[];
  for (const {
    id,
    cpe,
    expected: { matchedRuleIds, ...expected },
  } of vectors) {
    assert.deepEqual(resolveCpe(cpe), expected, id);
  }
});
