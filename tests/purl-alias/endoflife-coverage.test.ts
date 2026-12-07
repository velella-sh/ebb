import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  PRODUCTS_URL,
  collectAliasIdentifiers,
  matchIdentifiers,
  mergePublishedIdentifiers,
  readProducts,
} from "../../tools/purl-aliases-endoflife.js";
import type { AliasEntry, Product } from "../../tools/purl-aliases-endoflife.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const exec = promisify(execFile);
const SCRIPT = "dist/tools/purl-aliases-endoflife.js";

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
