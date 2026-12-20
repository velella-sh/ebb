import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cpeAliases } from "../../src/cpe-alias-data.js";
import { cpeFields, resolveCpe } from "../../src/cpe.js";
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
  const inventory = readJson("metrics/coverage/cpe-input.json") as {
    catalogCheckedAt: string;
    catalogProducts: number;
    candidateProducts: number;
    mappedProducts: number;
    items: { product: string; catalogCpe: string; purl?: string; status: string }[];
  };
  assert.equal(inventory.candidateProducts, inventory.items.length);
  if (inventory.catalogCheckedAt === productCatalog.checkedAt) {
    const products = readProducts(productCatalog);
    assert.equal(inventory.catalogProducts, products.length);
    for (const { product, catalogCpe } of inventory.items) {
      assert.ok(
        products
          .find(({ name }) => name === product)
          ?.identifiers.some(({ type, id }) => type === "cpe" && id === catalogCpe),
      );
    }
  }
  assert.equal(inventory.mappedProducts, aliases.length);
  const mapped = new Map(
    inventory.items.filter(({ status }) => status === "mapped").map(({ product, purl }) => [product, purl]),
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
    assert.equal(inventory.items.find(({ product }) => product === catalogProduct)?.catalogCpe, `cpe:2.3:${selector}`);
    assert.equal(resolveCpe(cpe).purl, purl);
  }
});

test("CPE 2.3 resolution follows the shared reader vectors", () => {
  const vectors = readJson("conformance/profiles/cpe/vectors.json") as {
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
