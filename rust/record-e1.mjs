// Records what the TypeScript identifier and version modules answer, for crates/ebb/tests/e1_diff.rs to replay.
//   npm run build && node rust/record-e1.mjs                        rewrites the committed cases
//   node rust/record-e1.mjs --fuzz 50 --seed 7 --out /tmp/e1.jsonl  a larger run; replay with EBB_E1_CASES=/tmp/e1.jsonl
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";

const load = (name) => import(new URL(`../dist/src/${name}.js`, import.meta.url));
const [purl, alias, cpe, product, vers, lines, index, images, semver, pep440] = await Promise.all(
  [
    "purl",
    "purl-alias",
    "cpe",
    "product-name",
    "vers",
    "line-states",
    "line-index",
    "image-variants",
    "vers/semver",
    "vers/pep440",
  ].map(load),
);

const { values: options } = parseArgs({
  options: {
    fuzz: { type: "string", default: "1" },
    seed: { type: "string", default: "1" },
    out: { type: "string", default: "crates/ebb/tests/fixtures/e1.jsonl" },
  },
});

let state = Number(options.seed);
const random = (limit) => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * limit);
};
const pick = (list) => list[random(list.length)];

// Every string the TypeScript tests, fixtures and vectors of these modules use is an input here.
const corpus = new Set();
const walk = (value) => {
  if (typeof value === "string") corpus.add(value);
  else if (value && typeof value === "object") Object.values(value).forEach(walk);
};
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const files = (directory, filter) =>
  readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter(filter)
    .sort()
    .map((file) => `${directory}/${file}`);
for (const file of [...files("tests/purl/fixtures", (f) => f.endsWith(".json")), ...files("tests/vers/fixtures", (f) => f.endsWith(".json"))])
  walk(json(file));
for (const name of ["aliases", "vers-edges", "range", "pep440-specifiers", "image-variants"])
  walk(json(`conformance/vectors/${name}.json`));
walk(json("conformance/cpe/vectors.json"));
const sources = files("tests", (f) => /(purl|vers|cpe|product|line|image|alias|pep440|semver)[^/]*(\/[^/]+)?\.test\.ts$/.test(f));
for (const file of sources)
  for (const [, , text] of readFileSync(file, "utf8").matchAll(/(["'`])((?:\\.|(?!\1)[^\\\n$])*)\1/g)) {
    try {
      corpus.add(JSON.parse(`"${text.replaceAll('\\"', '"').replaceAll('"', '\\"')}"`));
    } catch {
      corpus.add(text);
    }
  }
const strings = [...corpus].filter((text) => text.length <= 400).sort();
const of = (pattern) => strings.filter((text) => pattern.test(text));
const purls = of(/^\s*pkg:/);
const ranges = of(/^\s*vers:/i);
const cpes = of(/^cpe:/i);
const specifiers = of(/^\s*(===|~=|==|!=|<=|>=|<|>)/);
const versions = of(/^\s*[v=]?\d[^\s,|]{0,40}\s*$|^\d/);

const alphabet = [..."0123456789012345..--__++~~^:!=<>|*/@?#&% \t\nabcdefimprstvxABCRSVéİß\u00a0\ufeff𝄞", "rc", "alpha", "beta", "final", "sp", "snapshot", "dev", "post", "pre", "-r", "_p", "%2F", "%40", "pkg:", "vers:", "semver/", "npm/", "cpe:2.3:", "\\"];
const mutate = (text) => {
  const chars = [...text];
  for (let edits = 1 + random(3); edits > 0; edits--) {
    const at = random(chars.length + 1);
    const kind = random(3);
    if (kind === 0) chars.splice(at, 0, pick(alphabet));
    else if (kind === 1) chars.splice(at, 1);
    else chars.splice(at, 1, pick(alphabet));
  }
  return chars.join("");
};
const fuzz = Number(options.fuzz);
const inputs = (list, count) => [...list, ...Array.from({ length: count * fuzz }, () => mutate(pick(list)))];

const cases = [];
const run = (op, args, call) => {
  let expected;
  try {
    expected = { ok: call(...args) ?? null };
  } catch (error) {
    // A plain Error (not an EbbError) would be a crash in TypeScript; there is no code to compare.
    if (!error.code) return;
    expected = { err: [error.code, error.message] };
  }
  cases.push(JSON.stringify([op, args, expected]));
};

const anyString = inputs([...purls, ...ranges, ...cpes, ...versions.slice(0, 100)], 300);
for (const value of inputs(purls, 400)) {
  run("parsePurl", [value], purl.parsePurl);
  run("normalizePurl", [value], purl.normalizePurl);
  run("purlIdentity", [value], purl.purlIdentity);
  run("supportContextQualifiers", [value], (v) => purl.supportContextQualifiers(purl.parsePurl(v)));
  run("alias", [value], (v) => [alias.registeredRuleAlias(v), alias.genericRuleAlias(v)].map((x) => x ?? null));
}
const parts = ["", "a", "A_b", "a/b", "a::b", "@x", "é", "1.0", "x y", "..", "%", "a".repeat(32)];
const types = ["npm", "pypi", "git", "cpan", "mlflow", "julia", "chrome-extension", "maven", "NPM", "constructor", "1x", ""];
const keys = ["uuid", "repository_url", "A", "a.b", "a_b", "a-b", "ab", "1", "distribution", "release"];
for (let i = 0; i < 300 * fuzz; i++) {
  const object = { type: pick(types), name: pick(parts) };
  if (random(2)) object.namespace = pick(parts);
  if (random(2)) object.version = pick(parts);
  if (random(2)) object.subpath = pick(parts);
  if (random(2)) object.qualifiers = Object.fromEntries(Array.from({ length: 1 + random(4) }, () => [pick(keys), pick([...parts, "https://adb.databricks.com"])]));
  run("formatPurl", [object], purl.formatPurl);
}
for (const value of inputs(ranges, 500)) {
  run("parseVers", [value], vers.parseVers);
  run("parseVersLenient", [value], vers.parseVersLenient);
  run("normalizeVers", [value], vers.normalizeVers);
  run("validateVers", [value], vers.validateVersVersions);
}
const schemes = Object.keys(vers.SUPPORTED_SCHEMES);
const versionPool = inputs(versions, 1500);
for (const scheme of schemes)
  for (let i = 0; i < 300 * fuzz; i++) {
    const left = pick(versionPool);
    const right = random(4) ? pick(versionPool) : mutate(left);
    run("compare", [scheme, left, right], (s, a, b) => vers.versionScheme(s).compare(a, b));
  }
for (let i = 0; i < 1500 * fuzz; i++)
  run("versContains", [random(3) ? pick(ranges) : `vers:${pick(schemes)}/${pick([">=", "", "!="])}${pick(versions)}|<${pick(versions)}`, pick(versionPool)], vers.versContains);
for (const value of versionPool.slice(0, 800 * fuzz)) {
  run("semverRelease", [value], semver.semverRelease);
  run("strictSemver", [value, pick(versionPool)], (a, b) => [semver.isValidStrictSemver(a), semver.isValidStrictSemver(a) && semver.isValidStrictSemver(b) ? semver.compareStrictSemver(a, b) : null]);
  run("pep440Prerelease", [value], pep440.pep440Prerelease);
  run("releaseLineOf", [value], lines.releaseLineOf);
}
const specPool = inputs(specifiers, 200);
for (let i = 0; i < 2000 * fuzz; i++) {
  const specifier = random(3) ? pick(specPool) : `${pick(specPool)},${pick(specPool)}`;
  run("pep440Matches", [pick(versionPool), specifier], pep440.pep440Matches);
  if (i % 10 === 0) run("pep440Prereleases", [specifier], (s) => pep440.compilePep440(s).prereleases);
}
for (const value of inputs(cpes, 400)) {
  run("cpeFields", [value], cpe.cpeFields);
  run("resolveCpe", [value], cpe.resolveCpe);
  run("isCpeInput", [value], cpe.isCpeInput);
}
for (const value of anyString) {
  run("normalizeProductKey", [value], product.normalizeProductKey);
  run("productNameQuery", [value], product.productNameQuery);
}

// The replay must not read files that change on their own, so the committed cases carry a sample of the rules.
const rules = files("registry", (f) => /^[^/]+\.json$/.test(f))
  .map((file) => json(file))
  .flatMap((registry) => (registry.schemaVersion === "ebb.registry.v2" ? registry.rules : []))
  .filter((_, i) => fuzz > 1 || i % 40 === 0);
const products = product.productsFromRules(rules);
const digest = (record) => [record.id, record.purl, record.name, record.ecosystems, [...record.aliases], record.legacyName ?? null, product.productVersionScopeCount(record)];
run("products", [rules], () => products.map(digest));
const names = [...new Set(products.flatMap((record) => [...record.aliases]))].sort();
for (let i = 0; i < 300 * fuzz; i++) run("rank", [pick(names)], (name) => product.rankProductsForName(name, products).map((record) => record.purl));

// The image functions read tables that data updates rewrite, so only a fuzz run compares them.
if (fuzz > 1) {
  const tags = json("registry/tables/image-variants.json").rows;
  for (let i = 0; i < 300 * fuzz; i++) {
    const row = pick(tags);
    const tag = random(3) ? row.tag : row.digests?.length ? `${row.tag}@${pick(row.digests).digest}` : mutate(row.tag);
    run("baseImageOf", [row.imagePurl, tag], images.baseImageOf);
  }
  for (const family of ["debian", "ubuntu", "nodejs-lts", "alpine"])
    for (const name of [...json("registry/tables/codenames.json").rows.map((row) => row.codename), "Bookworm", "nope"]) {
      run("codename", [family, name], images.codename);
      run("nextCodename", [family, name], images.nextCodename);
    }
}

const row = { purl: "pkg:npm/a", line: "1", state: "active", date: "2026-01-01", url: "u", observed: "2026-06-01" };
for (const version of ["1.2.3", "v1", "2.0", "0.4.1", "x"])
  for (const asOf of [null, "", "2026-05-31", "2026-06-01"])
    for (const id of ["pkg:npm/a", "pkg:npm/b", null])
      run("checkLineState", [[row], id, version, asOf], (rows, p, v, day) => lines.checkLineState(rows, p ?? undefined, v, day ?? undefined).lineState);

// Line index files: a valid one and damaged copies of it.
const buildIndex = (blocks, sourcesByType, tweak = (x) => x) => {
  const parts = blocks.map((block) => deflateSync(JSON.stringify(block)));
  const directory = deflateSync(
    JSON.stringify(tweak({ sources: sourcesByType, blocks: blocks.map((block, i) => [Object.keys(block)[0], parts[i].length, Buffer.byteLength(JSON.stringify(block))]) })),
  );
  const header = Buffer.alloc(16);
  header.writeUInt32BE(0x45424c49, 0);
  header[4] = 1;
  header.writeUInt32BE(directory.length, 8);
  const file = Buffer.concat([header, directory, ...parts]);
  file.writeUInt32BE(file.length, 12);
  return file;
};
const sourcesByType = { npm: { url: "https://x/{name}/v/{version}#{name}", observed: "2026-12-01" } };
const blocks = [
  { "pkg:npm/a": ["", [0, 20000, "1.0.0"], [2, -5, "0.3.0"]], "pkg:npm/b": ["bee", [1, 1, "2.1.0"]] },
  { "pkg:npm/m%40x": ["", [0, 0, "1.0.0"]], "pkg:npm/n": ["", [3, 1, "1.0.0"]], "pkg:npm/o": ["", [0, -1, "1.0.0"]], "pkg:npm/p": ["", [0, 1, "x"]], "pkg:npm/q": ["%", [0, 1.5, "1.0.0"]], "pkg:npm/r%zz": ["", [0, 1, "1.0.0"]], "pkg:pypi/s": ["", [0, 1, "1.0.0"]] },
];
const good = buildIndex(blocks, sourcesByType);
const wanted = ["pkg:npm/a", "pkg:npm/b", "pkg:npm/0", "pkg:npm/c", "pkg:npm/m%40x", "pkg:npm/n", "pkg:npm/o", "pkg:npm/p", "pkg:npm/q", "pkg:npm/r%zz", "pkg:pypi/s", "zzz"];
const damaged = [
  good,
  good.subarray(0, 10),
  good.subarray(0, good.length - 1),
  Buffer.concat([good, Buffer.from([0])]),
  buildIndex(blocks, { npm: { url: 1 } }),
  buildIndex([blocks[1], blocks[0]], sourcesByType),
  buildIndex(blocks, sourcesByType, (d) => ({ ...d, blocks: d.blocks.map(([f, c, r]) => [f, c, r - 1]) })),
  buildIndex(blocks, sourcesByType, (d) => ({ ...d, blocks: d.blocks.map(([f, c, r]) => [f, c, r + 1]) })),
  buildIndex(blocks, sourcesByType, () => []),
];
for (let i = 0; i < 40 * fuzz; i++) {
  const copy = Buffer.from(good);
  copy[random(copy.length)] ^= 1 << random(8);
  damaged.push(copy);
}
for (const file of damaged) {
  let opened;
  let failure;
  try {
    opened = await index.openLineIndex(file);
  } catch (error) {
    failure = { err: [error.code, error.message] };
  }
  const found = [];
  for (const id of opened ? wanted : []) {
    try {
      found.push({ ok: await opened.lookup(id) });
    } catch (error) {
      found.push({ err: [error.code, error.message] });
    }
  }
  cases.push(JSON.stringify(["lineIndex", [file.toString("base64"), wanted], failure ?? { ok: [opened.observed, found] }]));
}

// The committed file keeps a spread of each operation; a fuzz run keeps everything.
const seen = new Map();
const kept = fuzz > 1 ? cases : [...new Set(cases)].filter((line) => {
  const key = line.slice(0, line.indexOf(",")) + (line.includes('"err"') ? "!" : "");
  const count = (seen.get(key) ?? 0) + 1;
  seen.set(key, count);
  return count <= 250;
});
writeFileSync(options.out, `${kept.join("\n")}\n`);
console.log(`${kept.length} cases from ${strings.length} corpus strings -> ${options.out}`);
