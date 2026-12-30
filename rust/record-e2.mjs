// Records what the TypeScript data modules answer, for crates/ebb/tests/e2_diff.rs to replay.
//   npm run build && node rust/record-e2.mjs                        rewrites the committed cases
//   node rust/record-e2.mjs --fuzz 40 --seed 7 --out /tmp/e2.jsonl  a larger run; replay with EBB_E2_CASES=/tmp/e2.jsonl
// The committed cases carry their own input, so a data change cannot break them. A fuzz run also compares the
// answers that depend on the bundled data.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const load = (name) => import(new URL(`../dist/src/${name}.js`, import.meta.url));
const [registry, bundle, delta, log, output, lookup, metadata, history, routes, loadData, source] = await Promise.all(
  [
    "registry",
    "data-bundle",
    "data-update/delta",
    "data-release-log",
    "data-update/rule-output",
    "lookup",
    "release-metadata",
    "release-history",
    "site-routes",
    "data/load",
    "data-source",
  ].map(load),
);

const { values: options } = parseArgs({
  options: {
    fuzz: { type: "string", default: "1" },
    seed: { type: "string", default: "1" },
    out: { type: "string", default: "crates/ebb/tests/fixtures/e2.jsonl" },
  },
});
const rounds = Number(options.fuzz);

let state = Number(options.seed);
const random = (limit) => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * limit);
};
const pick = (list) => list[random(list.length)];

const cases = [];
const record = (fn, args, run) => {
  let answer;
  try {
    const value = run(...structuredClone(args));
    answer = { ok: value === undefined ? null : value };
  } catch (error) {
    answer = { error: error.message };
  }
  cases.push({ fn, args, ...answer });
};

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const rulesOf = (ecosystem) => json(`registry/${ecosystem}.json`).rules;
const every = loadData.BUNDLED_ECOSYSTEMS.flatMap(rulesOf);

// Rules that use the optional fields, so the mutations reach every check.
const wanted = [
  "replacements",
  "requires",
  "releaseLineDeadlines",
  "endOfLifeMonth",
  "migration",
  "usage",
  "noDeadline",
  "noSuccessor",
  "singleSource",
  "unmaintainedEvidence",
  "runtimeSupport",
  "consequences",
  "releaseDate",
  "lts",
  "confidence",
  "x-npm",
  "x-usage",
  "x-ical",
];
const seeds = [...new Set(wanted.map((field) => every.find((rule) => field in rule)).filter(Boolean)), every[0]];

const junk = [
  null,
  true,
  false,
  0,
  1,
  -1,
  1.5,
  2147483648,
  "",
  " ",
  "x",
  "2026-02-30",
  "2026-12-01",
  "1999-01-01",
  "http://example.com",
  "https://example.com/a b",
  "https://example.com",
  "pkg:npm/A",
  "pkg:npm/a@1",
  "pkg:generic/x",
  "not a purl",
  "vers:npm/<1.0.0",
  "vers:pypi/>=2|<1",
  "vers:none/*",
  "end-of-life",
  "scheduled-end-of-life",
  "end-of-active-support",
  "tentative",
  "confirmed",
  "source",
  [],
  [""],
  ["a", 1],
  {},
  { a: 1 },
  { "1.x": "2026-01-01" },
  { 2: "2026-01-01", "01": "x" },
  [{}],
  [null],
];
const keys = [...wanted, "id", "ecosystem", "purl", "vers", "event", "title", "severity", "deadline", "sources",
  "provenance", "estimated", "usageScope", "calendarSequence", "replacement", "unknownField", "x-Bad", "x-ruby",
  "x-release-line-deadlines", "url"];

/** Walks to a random object or array inside the value and changes one member. */
function mutate(value) {
  let node = value;
  for (let depth = random(4); depth > 0; depth--) {
    const children = Object.values(node).filter((child) => child && typeof child === "object" && Object.keys(child).length);
    if (!children.length) break;
    node = pick(children);
  }
  const names = Object.keys(node);
  const key = Array.isArray(node) ? random(node.length + 1) : random(3) === 0 || !names.length ? pick(keys) : pick(names);
  if (random(3) === 0) {
    if (Array.isArray(node)) node.splice(key, 1);
    else delete node[key];
  } else node[key] = structuredClone(pick(junk));
  return value;
}

const wrap = (rules) => ({ schemaVersion: "ebb.registry.v2", ecosystem: rules[0]?.ecosystem ?? "npm", rules });
const source_ = { title: "t", url: "https://example.com/a", accessedAt: "2026-01-02" };
const extras = {
  freshness: { maxReviewAgeDays: 30 },
  unmaintained: [
    { purl: "pkg:npm/a", evidence: [{ kind: "repository-archived", confidence: "confirmed", source: source_, observedAt: "2026-01-01" }] },
    { purl: "pkg:npm/b", evidence: [{ kind: "publication-inactive", confidence: "low", source: source_, observedAt: "2026-01-01", lastPublishedAt: "2020-01-01", thresholdDays: 730 }] },
  ],
  runtimeSupport: [
    {
      purl: "pkg:npm/a", runtime: "pkg:generic/node", latest: "1.0.0", constraint: "<12",
      source: { url: "https://example.com", accessedAt: "2026-01-01" },
      history: { url: "https://example.com", accessedAt: "2026-01-01" },
      lines: [{ version: "10", ruleId: "r", deadline: "2021-04-30", vers: "vers:semver/>=10|<11", source: { url: "https://example.com", accessedAt: "2026-01-01" } }],
    },
  ],
  supportContext: {
    claims: [{ id: "c", layer: "upstream", purl: "pkg:npm/a", vers: "vers:npm/<1", status: "supported", scope: { plan: "p" }, sources: [source_], conditions: ["x"] }],
    fixes: [{ id: "f", layer: "distribution", purl: "pkg:npm/a", vers: "vers:npm/<1", build: "b", advisory: { id: "A", url: "https://example.com" }, sources: [source_] }],
  },
};

for (const value of [null, [], "x", 1, {}, { schemaVersion: 2 }, wrap([]), { ...wrap([]), ...extras }])
  record("issues", [value], registry.registryV2Issues);
for (let index = 0; index < 160 * rounds; index++) {
  const value = wrap([structuredClone(pick(random(4) ? seeds : every))]);
  if (random(3) === 0) value.rules.push(structuredClone(pick([value.rules[0], 1, pick(seeds)])));
  if (random(3) === 0) Object.assign(value, structuredClone(extras));
  for (let times = 1 + random(3); times > 0; times--) mutate(value);
  record("issues", [value], registry.registryV2Issues);
}
for (const rule of seeds) {
  record("legacy", [rule], registry.legacyRule);
  record("output", [rule], output.ruleOutput);
  for (const version of ["1", "v2.3", " 10.1 ", "0!3.4", "x", "18.19.0", ""])
    record("deadline", [rule, version], (r, v) => registry.deadlineForVersion(r, v));
}

// Bundles: small ones built here, then damaged.
const files = (note) => ({
  "registry/npm.json": { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: seeds.filter((r) => r.ecosystem === "npm").slice(0, 2), note },
  "registry/github-actions-shas.json": { "z\u{1F600}": "1", "z\uFFFF": note },
});
const bundleOf = (version, note, padding = 40) => {
  const content = files(note);
  delete content["registry/npm.json"].note;
  content["registry/github-actions-shas.json"].pad = "shared-padding-".repeat(padding);
  const entries = Object.entries(content).map(([path, file]) => {
    const text = bundle.canonicalJson(file);
    return {
      path,
      kind: path.endsWith("-shas.json") ? "sha-map" : "registry",
      ...(path.endsWith("-shas.json") ? {} : { ecosystem: "npm", rules: file.rules.length }),
      sha256: bundle.sha256Hex(text),
      bytes: Buffer.byteLength(text),
    };
  });
  const manifest = {
    schemaVersion: "ebb.data-bundle.v2", sequence: 1, version, createdAt: `${version.replaceAll(".", "-")}T00:00:00Z`,
    minimumEbbVersion: "0.2.1", contentDigest: bundle.computeContentDigest(entries), files: entries,
  };
  return { manifest, files: content };
};
const good = bundleOf("2026.12.01", "a");
record("canonical", [good], bundle.canonicalJson);
for (const value of [1.5, 2 ** 53, -0, { b: [1, null, true], a: "\u0001\u007f\u2028\"\\" }]) record("canonical", [value], bundle.canonicalJson);
for (let index = 0; index < 100 * rounds; index++) {
  const value = structuredClone(good);
  if (random(5) === 0) value.manifest.minimumEbbVersion = pick(["0.2.0", "0.1.0"]);
  for (let times = 1 + random(2); times > 0; times--) mutate(value);
  record("shape", [value], bundle.dataBundleShapeProblems);
  if (bundle.dataBundleShapeProblems(value).length === 0) record("integrity", [value], bundle.dataBundleIntegrityProblems);
}

const serialize = (value) => Buffer.from(bundle.serializeDataBundle(value));
const signature = Buffer.from('{"synthetic":true}');
for (let index = 0; index < 4 * rounds; index++) {
  const base = serialize(bundleOf("2026.12.01", "a".repeat(random(80)), 20 + random(60)));
  const target = serialize(bundleOf("2026.12.02", "b".repeat(random(80)), 20 + random(60)));
  record("delta", [base.toString(), target.toString()], (from, to) =>
    delta.createDataDelta(Buffer.from(from), Buffer.from(to), { signature: { name: "s", bytes: signature } }) ?? null,
  );
}

let released = "";
for (let index = 1; index <= 3; index++) {
  const next = { version: `2026.12.0${index}`, contentDigest: `sha256:${"a".repeat(64)}`, bundleSha256: `sha256:${"b".repeat(64)}`, createdAt: "2026-12-01T00:00:00Z" };
  record("append", [released, next], log.appendReleaseLog);
  released = log.appendReleaseLog(released, next);
}
for (let index = 0; index < 60 * rounds; index++) {
  const lines = released.slice(0, -1).split("\n");
  const line = random(lines.length);
  const entry = JSON.parse(lines[line]);
  mutate(entry);
  lines[line] = random(4) === 0 ? lines[pick([0, 1, 2])] : JSON.stringify(entry);
  if (random(8) === 0) lines.splice(random(lines.length), 1);
  record("log", [lines.join("\n") + (random(10) ? "\n" : "")], log.verifyReleaseLog);
}

// Answers that read the bundled data.
if (rounds > 1) {
  for (const rule of every) {
    record("legacy", [rule], registry.legacyRule);
    record("url", [rule.id], (id) => routes.canonicalRuleUrl(id) ?? null);
  }
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  record("bundle", [{ createdAt: "2026-12-30T00:00:00Z", minimumEbbVersion: "0.3.4" }], () => "");
  cases.at(-1).ok = digest(bundle.serializeDataBundle(await bundle.buildDataBundle({ root: ".", ...cases.at(-1).args[0] })));
  const data = source.resolveActiveDataSync({ pinnedVersion: "bundled" });
  const purls = [...new Set(every.map((rule) => rule.purl))];
  for (const purl of purls) {
    record("owners", [purl], (p) => data.registryOwners(p) ?? null);
    record("history", [purl], (p) => history.releaseHistoryFor(p));
  }
  for (const row of json("registry/tables/release-metadata.json").rows)
    for (const release of [row.releases[0], { version: "0.0.0-none" }])
      record("metadata", [row.purl, release.version], (p, v) => metadata.releaseMetadata(p, v, { asOf: "2026-06-01" }));
  const names = ["node", "python", "Node.js", "postgres", "k8s", "go", "nodjs", "djang", "", "???", "react", "pkg:npm/request", "pkg:githubactions/actions/checkout", "pkg:npm/none-such", "pkg:bad"];
  for (let index = 0; index < 4 * rounds; index++) names.push(pick([...purls, pick(purls).split("/").at(-1)]));
  for (const name of names)
    for (const version of [undefined, "18", "2.7.0"]) {
      const args = version === undefined ? [name] : [name, version];
      try {
        cases.push({ fn: "lookup", args, ok: lookup.renderLookupText(await lookup.lookupProduct(...args)) });
      } catch (error) {
        cases.push({ fn: "lookup", args, error: error.message });
      }
    }
}

writeFileSync(options.out, cases.map((item) => `${JSON.stringify(item)}\n`).join(""));
console.log(`${cases.length} cases in ${options.out}`);
