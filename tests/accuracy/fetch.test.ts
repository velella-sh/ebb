import { readFileSync } from "node:fs";
import { test, afterEach, describe } from "node:test";
import { parseProduct, productIds, fetchProducts } from "../../tools/accuracy/fetch.js";
import assert from "node:assert/strict";

test("extracts release cycles and response hashes from three recorded v1 responses", () => {
  for (const [product, line] of [
    ["nodejs", "20"],
    ["php", "8.3"],
    ["python", "3.11"],
  ] as const) {
    const bytes = readFileSync(`tests/fixtures/accuracy/${product}.json`);
    const value = parseProduct(product, bytes);
    const cycle = value.cycles.find(({ name }) => name === line);
    assert.ok(cycle?.released && cycle.latest && cycle.dates.eol);
    assert.match(value.sha256, /^[0-9a-f]{64}$/u);
    assert.equal(value.policy?.startsWith("https://"), true);
  }
  assert.throws(() => parseProduct("unknown", Buffer.from('{"result":{}}')), /Invalid/u);
  assert.deepEqual(productIds({ aliases: [{ endoflife: "b" }, { endoflife: "a" }, {}, { endoflife: "b" }] }), [
    "a",
    "b",
  ]);
});

describe("fetch edge cases", () => {
  const original = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = original;
  });

  const body = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

  test("productIds deduplicates and sorts endoflife aliases", () => {
    assert.deepEqual(productIds({ aliases: [{ endoflife: "b" }, {}, { endoflife: "a" }, { endoflife: "b" }] }), [
      "a",
      "b",
    ]);
  });

  test("parseProduct normalises cycles, nulls empty fields and validates the policy link", () => {
    const product = parseProduct(
      "demo",
      body({
        result: {
          name: "demo",
          links: { releasePolicy: "https://example.com/policy" },
          releases: [
            {
              name: "2",
              releaseDate: "2025-01-01",
              latest: { name: "2.1" },
              eolFrom: "2027-01-01",
              eoasFrom: "",
              eoesFrom: null,
            },
            { name: "1", latest: null },
          ],
        },
      }),
    );
    assert.equal(product.policy, "https://example.com/policy");
    assert.deepEqual(
      product.cycles.map(({ name }) => name),
      ["1", "2"],
    );
    assert.deepEqual(product.cycles[1]!.dates, { eol: "2027-01-01", support: null, extendedSupport: null });
    assert.equal(product.cycles[0]!.latest, null);
    assert.match(product.sha256, /^[a-f0-9]{64}$/);
    const bad = parseProduct(
      "demo",
      body({ result: { name: "demo", links: { releasePolicy: "http://x y" }, releases: [] } }),
    );
    assert.equal(bad.policy, null);
  });

  test("parseProduct rejects mismatched names, bad cycles and duplicates", () => {
    assert.throws(
      () => parseProduct("demo", body({ result: { name: "other", releases: [] } })),
      /Invalid endoflife.date response/,
    );
    assert.throws(() => parseProduct("demo", body({})), /Invalid endoflife.date response/);
    assert.throws(
      () => parseProduct("demo", body({ result: { name: "demo", releases: [{ name: "<bad>" }] } })),
      /Invalid release cycle name/,
    );
    assert.throws(
      () => parseProduct("demo", body({ result: { name: "demo", releases: [{ name: "1" }, { name: "1" }] } })),
      /Duplicate release cycles/,
    );
  });

  test("fetchProducts reads each product serially and reports HTTP failures", async () => {
    const seen: string[] = [];
    globalThis.fetch = (async (url: string) => {
      seen.push(String(url));
      return new Response(JSON.stringify({ result: { name: "a b".replace(" ", "-"), releases: [{ name: "1" }] } }));
    }) as typeof fetch;
    const snapshot = await fetchProducts(["a-b"]);
    assert.match(seen[0]!, /\/a-b\/$/);
    assert.equal(snapshot.products[0]!.cycles.length, 1);
    assert.ok(!Number.isNaN(Date.parse(snapshot.fetchedAt)));

    globalThis.fetch = (async () => new Response("no", { status: 503 })) as typeof fetch;
    await assert.rejects(fetchProducts(["x"]), /HTTP 503/);
  });
});
