import assert from "node:assert/strict";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { check, checkAll, createEbb, rulesFor } from "../../src/index.js";
import { check as browserCheck } from "../../src/browser.js";
import { createCanonicalAliases } from "../../src/purl-alias-data.js";
import { isIsoDate } from "../../src/registry.js";
import { parsePurl, purlIdentity } from "../../src/purl.js";
import {
  collectAliasIdentifiers,
  PRODUCTS_URL,
  matchIdentifiers,
  mergePublishedIdentifiers,
  readProducts,
  type AliasEntry,
  type Product,
} from "../../tools/purl/purl-aliases-endoflife.js";
import { auditGenericPurls, readRepositoryReviews } from "../../tools/purl/purl-audit.js";
import { registryRules } from "../../tools/rules/rule-cases.js";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { type ImporterContext } from "../../tools/importers/types.js";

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
  assert.equal(check("pkg:github/nodejs/unknown", version).status, "no-data");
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

const exec = promisify(execFile);
const SCRIPT = "dist/tools/purl/purl-aliases-endoflife.js";

const product = (name: string, ...identifiers: Product["identifiers"]): Product => ({ name, identifiers });

test("readProducts keeps only cpe and purl identifiers and rejects malformed responses", () => {
  const products = readProducts({
    result: [
      {
        name: "node",
        identifiers: [
          { type: "purl", id: "pkg:npm/node" },
          { type: "cpe", id: "cpe:2.3:a:nodejs:node.js:*" },
          { type: "repology", id: "nodejs" },
        ],
      },
    ],
  });
  assert.deepEqual(products, [
    {
      name: "node",
      identifiers: [
        { type: "purl", id: "pkg:npm/node" },
        { type: "cpe", id: "cpe:2.3:a:nodejs:node.js:*" },
      ],
    },
  ]);
  for (const bad of [null, "x", {}, { result: "no" }, { result: [] }]) {
    assert.throws(() => readProducts(bad), /non-empty endoflife\.date products response/);
  }
  for (const bad of [
    [null],
    [{ name: 3, identifiers: [] }],
    [{ name: "Bad Name", identifiers: [] }],
    [{ name: "ok", identifiers: "no" }],
    [{ name: "ok", identifiers: [{ type: "purl" }] }],
    [{ name: "ok", identifiers: [null] }],
  ]) {
    assert.throws(() => readProducts({ result: bad }), /Invalid product or identifier/);
  }
});

test("matchIdentifiers separates unique and ambiguous published identities", () => {
  const products = [
    product(
      "alpha",
      { type: "purl", id: "pkg:npm/alpha" },
      { type: "cpe", id: "cpe:2.3:a:v:alpha" },
      { type: "cpe", id: "junk" },
    ),
    product("beta", { type: "purl", id: "pkg:npm/shared" }, { type: "purl", id: "not a purl" }),
    product("gamma", { type: "purl", id: "pkg:npm/shared" }),
    product("delta", { type: "purl", id: "pkg:npm/other" }, { type: "cpe", id: "cpe:/a:x" }),
  ];
  const { unique, ambiguous } = matchIdentifiers(products, new Set(["pkg:npm/alpha", "pkg:npm/shared"]));
  assert.deepEqual([...unique.keys()], ["pkg:npm/alpha"]);
  assert.deepEqual(unique.get("pkg:npm/alpha")!.cpe, ["cpe:2.3:a:v:alpha"]);
  assert.deepEqual([...ambiguous], [["pkg:npm/shared", ["beta", "gamma"]]]);
});

test("collectAliasIdentifiers fetches the products list", async () => {
  const context = {
    now: new Date("2026-12-07"),
    fetchText: async (url: string) => {
      assert.equal(url, PRODUCTS_URL);
      return JSON.stringify({ result: [product("alpha", { type: "purl", id: "pkg:npm/alpha" })] });
    },
  } as unknown as ImporterContext;
  const unique = await collectAliasIdentifiers(context, new Set(["pkg:npm/alpha"]));
  assert.equal(unique.get("pkg:npm/alpha")!.endoflife, "alpha");
});

test("mergePublishedIdentifiers combines legacy and canonical identities and reports conflicts", () => {
  const products = [
    product("one", { type: "purl", id: "pkg:npm/one" }),
    product("canon-a", { type: "purl", id: "pkg:npm/canon-a" }),
    product("legacy-b", { type: "purl", id: "pkg:npm/legacy-b" }),
    product("canon-b", { type: "purl", id: "pkg:npm/canon-b" }),
    product("dup-1", { type: "purl", id: "pkg:npm/dup" }),
    product("dup-2", { type: "purl", id: "pkg:npm/dup" }),
    product("via-canon", { type: "purl", id: "pkg:npm/via-canon-target" }),
  ];
  const canonicalByPurl = new Map([
    ["pkg:npm/canon-a-old", { canonical: "pkg:npm/canon-a", source: "https://example.com/a" }],
    ["pkg:npm/legacy-b", { canonical: "pkg:npm/canon-b", source: "https://example.com/b" }],
    ["pkg:npm/no-match", { canonical: "pkg:npm/nothing", source: "https://example.com/n" }],
    ["pkg:npm/via-canon-old", { canonical: "pkg:npm/via-canon-target", source: "https://example.com/v" }],
    ["pkg:npm/dup-old", { canonical: "pkg:npm/dup", source: "https://example.com/d" }],
  ]);
  const existing: AliasEntry[] = [
    { purl: "pkg:npm/removed", cpe: [], source: "s", endoflife: "gone", checkedAt: "2026-01-01" },
    { purl: "pkg:npm/one", cpe: [], source: "s", endoflife: "one", checkedAt: "2026-01-01" },
    { purl: "pkg:npm/plain", cpe: [], source: "s", checkedAt: "2026-01-01" },
  ];
  const keys = new Set([
    "pkg:npm/one",
    "pkg:npm/canon-a-old",
    "pkg:npm/legacy-b",
    "pkg:npm/no-match",
    "pkg:npm/via-canon-old",
    "pkg:npm/dup",
    "pkg:npm/dup-old",
    "pkg:npm/unmatched",
  ]);
  const { aliases, notes } = mergePublishedIdentifiers(products, keys, canonicalByPurl, existing, "2026-12-07");
  const byPurl = Object.fromEntries(aliases.map((alias) => [alias.purl, alias]));
  assert.equal(byPurl["pkg:npm/one"]!.endoflife, "one");
  assert.equal(byPurl["pkg:npm/canon-a-old"]!.endoflife, "canon-a");
  assert.match(byPurl["pkg:npm/canon-a-old"]!.endoflifeSource!, /\/canon-a\/$/);
  assert.equal(byPurl["pkg:npm/legacy-b"]!.endoflife, undefined);
  assert.equal(byPurl["pkg:npm/no-match"]!.canonical, "pkg:npm/nothing");
  assert.equal(byPurl["pkg:npm/via-canon-old"]!.endoflife, "via-canon");
  assert.equal(byPurl["pkg:npm/dup"], undefined);
  assert.equal(byPurl["pkg:npm/dup-old"]!.endoflife, undefined);
  assert.equal(byPurl["pkg:npm/unmatched"], undefined);
  assert.match(notes.join("\n"), /Ambiguous pkg:npm\/dup: dup-1, dup-2/);
  assert.match(notes.join("\n"), /Ambiguous pkg:npm\/legacy-b and pkg:npm\/canon-b: legacy-b, canon-b/);
  assert.match(notes.join("\n"), /Removed pkg:npm\/removed: gone/);
  assert.doesNotMatch(notes.join("\n"), /Removed pkg:npm\/one/);
});

async function cli(args: string[]) {
  try {
    const result = await exec(process.execPath, [SCRIPT, ...args], { maxBuffer: 64 * 1024 * 1024 });
    return { ...result, code: 0 };
  } catch (error) {
    const { stdout, stderr, code } = error as { stdout: string; stderr: string; code: number };
    return { stdout, stderr, code };
  }
}

test("purl-aliases-endoflife CLI merges a local products file and rewrites outputs elsewhere", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-aliases-"));
  try {
    const input = join(dir, "products.json");
    await writeFile(
      input,
      JSON.stringify({
        result: [
          product("nodejs", { type: "purl", id: "pkg:npm/node" }, { type: "cpe", id: "cpe:2.3:a:nodejs:node.js:*" }),
          product("other", { type: "repology", id: "x" }),
        ],
      }),
    );
    const output = join(dir, "aliases.json");
    const runtime = join(dir, "runtime.ts");
    const products = join(dir, "products-out.json");
    const run = await cli([
      "--input",
      input,
      "--checked-at",
      "2026-12-07",
      "--output",
      output,
      "--runtime-output",
      runtime,
      "--products-output",
      products,
    ]);
    assert.equal(run.code, 0, run.stderr);
    assert.equal(JSON.parse(await readFile(output, "utf8")).schemaVersion, "ebb.aliases.v1");
    assert.match(await readFile(runtime, "utf8"), /createCanonicalAliases/);
    assert.deepEqual(
      JSON.parse(await readFile(products, "utf8")).result.map((entry: Product) => entry.name),
      ["nodejs"],
    );

    const stdout = await cli(["--input", input, "--checked-at", "2026-12-07"]);
    assert.equal(stdout.code, 0, stdout.stderr);
    assert.equal(JSON.parse(stdout.stdout).schemaVersion, "ebb.aliases.v1");

    const canonical = join(dir, "canonical.json");
    const only = await cli(["--canonical-only", "--checked-at", "2026-12-07", "--output", canonical]);
    assert.equal(only.code, 0, only.stderr);
    assert.ok(JSON.parse(await readFile(canonical, "utf8")).aliases.length > 0);

    assert.match((await cli(["--canonical-only", "--input", input])).stderr, /reads the existing registry/);
    assert.match((await cli(["--checked-at", "tomorrow"])).stderr, /calendar date/);
    await writeFile(input, JSON.stringify({ result: [] }));
    assert.match((await cli(["--input", input])).stderr, /non-empty endoflife\.date/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
