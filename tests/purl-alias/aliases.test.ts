import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { check, checkAll, createEbb, rulesFor } from "../../src/index.js";
import { check as browserCheck } from "../../src/browser.js";
import { createCanonicalAliases } from "../../src/purl-alias-data.js";
import { isIsoDate } from "../../src/registry.js";
import { parsePurl, purlIdentity } from "../../src/purl.js";
import { collectAliasIdentifiers } from "../../tools/purl-aliases-endoflife.js";
import { auditGenericPurls, readRepositoryReviews } from "../../tools/purl-audit.js";
import { registryRules } from "../../tools/rule-cases.js";

const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));

test("published aliases match the current audit and compiled resolver", async () => {
  const schema = await readJson("schemas/aliases.v1.schema.json");
  const document = (await readJson("registry/aliases.json")) as {
    aliases: { purl: string; canonical?: string; checkedAt: string }[];
  };
  const validate = new Ajv2020({ strict: false }).compile(schema);
  assert.ok(validate(document), JSON.stringify(validate.errors));
  const rules = await registryRules(process.cwd());
  const stored = new Set(rules.map(({ purl }) => purl));
  const mappings = document.aliases.flatMap(({ purl, canonical }) => (canonical ? [[canonical, purl]] : []));
  // Migrated identities are stored under the canonical key, so only unmigrated generic rows remain in the audit.
  const audited = auditGenericPurls(rules, [], readRepositoryReviews(process.cwd())).rows.flatMap(
    ({ purl, candidate }) => (candidate ? [[candidate, purl]] : []),
  );
  assert.deepEqual(
    audited,
    mappings.filter(([alias, legacy]) => parsePurl(alias!).type !== "generic" && stored.has(legacy!)),
  );
  assert.deepEqual(mappings, [...createCanonicalAliases()]);
  assert.equal(new Set(document.aliases.map(({ purl }) => purl)).size, document.aliases.length);
  assert.equal(new Set(mappings.map(([canonical]) => canonical)).size, mappings.length);
  const vectors = (await readJson("conformance/vectors/aliases.json")) as { id: string }[];
  // These vectors exercise docs/identifiers.md#endoflifedate-product-mappings.
  assert.deepEqual(
    vectors.filter(({ id }) => id.startsWith("eoldate-")).map(({ id }) => id),
    [
      "eoldate-published-purl-exact",
      "eoldate-published-purl-case",
      "eoldate-published-purl-decoration",
      "eoldate-ambiguous-purl-unmapped",
      "eoldate-name-only-unmapped",
    ],
  );
  for (const { purl, checkedAt, canonical } of document.aliases) {
    assert.ok(isIsoDate(checkedAt));
    if (!canonical) {
      assert.ok(stored.has(purl));
      continue;
    }
    assert.equal(purlIdentity(canonical), canonical);
    if (parsePurl(canonical).type === "generic") {
      assert.ok(stored.has(purl));
      assert.ok(!stored.has(canonical), `alias would shadow a real registry PURL: ${canonical}`);
    } else {
      // The stored key switched to the canonical identity. The legacy key matches only through this table.
      assert.ok(stored.has(canonical), `canonical PURL is not stored: ${canonical}`);
      assert.ok(!stored.has(purl), `legacy key is still stored: ${purl}`);
    }
  }
  const first = document.aliases[0]!;
  assert.equal(validate({ ...document, aliases: [{ ...first, deadline: "2099-01-01" }] }), false);
});

test("endoflife.date collects only unambiguous PURL identities and omits lifecycle data", async () => {
  const fixture = {
    result: [
      {
        name: "node",
        releases: [{ eolFrom: "2027-01-01" }],
        identifiers: [
          { type: "purl", id: "pkg:github/nodejs/node" },
          { type: "cpe", id: "cpe:2.3:a:nodejs:node.js" },
        ],
      },
      { name: "a", identifiers: [{ type: "purl", id: "pkg:generic/ambiguous" }] },
      { name: "b", identifiers: [{ type: "purl", id: "pkg:generic/ambiguous" }] },
      { name: "ruby", identifiers: [{ type: "purl", id: "pkg:gem/ruby" }] },
    ],
  };
  const context = {
    now: new Date("2026-12-02"),
    async fetchText(url: string) {
      assert.equal(url, "https://endoflife.date/api/v1/products/full");
      return JSON.stringify(fixture);
    },
  };
  const result = await collectAliasIdentifiers(
    context,
    new Set(["pkg:github/nodejs/node", "pkg:generic/ruby", "pkg:generic/ambiguous"]),
  );
  assert.deepEqual(
    [...result],
    [
      [
        "pkg:github/nodejs/node",
        {
          endoflife: "node",
          cpe: ["cpe:2.3:a:nodejs:node.js"],
          source: "https://endoflife.date/api/v1/products/node/",
        },
      ],
    ],
  );
});

test("canonical and legacy PURLs report equivalent direct and batch results", async () => {
  const legacy = "pkg:generic/nodejs";
  const alias = "pkg:github/nodejs/node";
  const version = "20.0.0";
  assert.ok(rulesFor(legacy).length > 0);
  assert.deepEqual(rulesFor(alias), rulesFor(legacy));
  const direct = check(alias, version);
  assert.notEqual(direct.status, "ok");
  assert.ok(direct.matches.every((match) => match.matchedVia === undefined));
  const expected = { ...direct, matches: direct.matches.map((match) => ({ ...match, matchedVia: "alias" })) };
  assert.deepEqual(check(legacy, version), expected);
  assert.deepEqual(browserCheck("pkg:github/NodeJS/Node@20.0.0#src", version), direct);
  assert.deepEqual(
    checkAll([
      { purl: alias, version },
      { purl: legacy, version },
    ]).results,
    [direct, expected],
  );
  assert.equal(check("pkg:github/nodejs/unknown", version).status, "ok");
  const instance = createEbb({ ecosystems: [rulesFor(alias)] });
  assert.deepEqual(instance.rulesFor(alias), instance.rulesFor(legacy));
  assert.equal(instance.check(legacy, version).matches[0]?.matchedVia, "alias");
  // Exact stored keys keep precedence when a data set carries both identities.
  const legacyRules = rulesFor(alias).map((rule) => ({ ...rule, purl: legacy }));
  const canonicalRules = rulesFor(alias).slice(0, 1);
  const isolated = createEbb({ ecosystems: [legacyRules, canonicalRules] });
  assert.deepEqual(isolated.rulesFor(alias), canonicalRules);
  assert.deepEqual(isolated.rulesFor(legacy), legacyRules);
  assert.equal(
    check("pkg:rpm/redhat/nodejs", version).matches.some(({ matchedVia }) => matchedVia),
    false,
  );
  const schema = new Ajv2020({ strict: false }).compile(await readJson("schemas/result.v1.schema.json"));
  assert.ok(schema(expected), JSON.stringify(schema.errors));
});
