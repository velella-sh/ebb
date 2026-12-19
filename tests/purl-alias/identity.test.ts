import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  type AliasEntry,
  matchIdentifiers,
  mergePublishedIdentifiers,
  readProducts,
} from "../../tools/purl/purl-aliases-endoflife.js";

const fixture = "tests/fixtures/endoflife-full/products.json";

test("published PURL identities ignore supported case differences and decorations, and report ambiguities and removals", async () => {
  const products = readProducts(JSON.parse(await readFile(fixture, "utf8")));
  const keys = new Set([
    "pkg:docker/library/node",
    "pkg:github/jetbrains/kotlin",
    "pkg:github/python/cpython@3.10.19?arch=amd64#src",
    "pkg:docker/library/varnish",
    "pkg:generic/nodejs",
    "pkg:generic/kotlin",
  ]);
  const { unique, ambiguous } = matchIdentifiers(products, keys);
  assert.deepEqual(Object.fromEntries([...unique].map(([purl, { endoflife }]) => [purl, endoflife])), {
    "pkg:docker/library/node": "nodejs",
    "pkg:github/jetbrains/kotlin": "kotlin",
    "pkg:github/python/cpython": "python",
  });
  assert.deepEqual(Object.fromEntries(ambiguous), { "pkg:docker/library/varnish": ["varnish", "vinyl-cache"] });
  const old: AliasEntry = {
    purl: "pkg:generic/nodejs",
    canonical: "pkg:github/nodejs/node",
    endoflife: "nodejs",
    source: "https://github.com/nodejs/node",
    endoflifeSource: "https://endoflife.date/api/v1/products/nodejs/",
    checkedAt: "2026-12-02",
    cpe: [],
  };
  const lookup = new Map([
    [old.purl, { canonical: old.canonical!, source: old.source }],
    ["pkg:generic/python", { canonical: "pkg:github/python/cpython", source: "https://github.com/python/cpython" }],
  ]);
  const merged = mergePublishedIdentifiers(
    products,
    new Set([...keys, "pkg:generic/python"]),
    lookup,
    [old],
    "2026-12-05",
  );
  assert.deepEqual(merged.notes, [
    "Ambiguous pkg:docker/library/varnish: varnish, vinyl-cache",
    "Removed pkg:generic/nodejs: nodejs",
  ]);
  assert.equal(merged.aliases.find(({ purl }) => purl === old.purl)?.canonical, old.canonical);
  assert.equal(merged.aliases.find(({ purl }) => purl === "pkg:generic/python")?.endoflife, "python");
  assert.ok(!merged.aliases.some(({ endoflife }) => endoflife === "varnish"));
  assert.throws(() => readProducts({ result: [] }), /non-empty/u);
});

test("CLI reproduces the upstream subset offline and sends alias change notes to stderr", () => {
  const script = "dist/tools/purl/purl-aliases-endoflife.js";
  const args = ["--input", fixture, "--checked-at", "2026-12-05"];
  const run = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /Removed pkg:pypi\/django: django/u);
  const actual = JSON.parse(run.stdout) as { aliases: AliasEntry[] };
  assert.deepEqual(
    actual.aliases.flatMap(({ purl, endoflife }) => (endoflife ? [[purl, endoflife]] : [])),
    [
      ["pkg:docker/library/node", "nodejs"],
      ["pkg:generic/python", "python"],
      ["pkg:github/python/cpython", "python"],
    ],
  );
  assert.equal(
    actual.aliases.find(({ purl }) => purl === "pkg:generic/python")?.canonical,
    "pkg:github/python/cpython",
  );
  assert.equal(
    execFileSync(process.execPath, [script, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }),
    run.stdout,
  );
});
