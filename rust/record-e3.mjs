// Records what the TypeScript check engine answers, for crates/ebb/tests/e3_diff.rs to replay.
//   npm run build && node rust/record-e3.mjs                        rewrites the committed cases
//   node rust/record-e3.mjs --fuzz 4 --seed 7 --out /tmp/e3.jsonl   a larger run over the bundled data and cases/;
//                                                                   replay with EBB_E3_CASES=/tmp/e3.jsonl
//   node rust/record-e3.mjs --scale /tmp/scale                      writes the scale profile for e3_vectors.rs
// The committed cases run over their own rules, recorded in the first line, so a data change cannot break them.
// Answers are recorded as JSON text: the replay compares bytes, key order included.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: {
    fuzz: { type: "string" },
    seed: { type: "string", default: "1" },
    out: { type: "string", default: "crates/ebb/tests/fixtures/e3.jsonl" },
    scale: { type: "string" },
  },
});

if (options.scale) {
  const { buildScaleProfile } = await import("../dist/tools/conformance/conformance-scale.js");
  const { registries, vectors } = buildScaleProfile(process.cwd());
  mkdirSync(options.scale, { recursive: true });
  for (const [name, registry] of registries) writeFileSync(join(options.scale, `${name}.json`), JSON.stringify(registry));
  writeFileSync(join(options.scale, "vectors.json"), JSON.stringify(vectors));
  console.log(`${vectors.vectors.length} scale vectors in ${options.scale}`);
  process.exit(0);
}

// Never read downloaded data.
process.env.EBB_DATA_DIR = mkdtempSync(join(tmpdir(), "ebb-e3-"));

const load = (name) => import(new URL(`../dist/src/${name}.js`, import.meta.url));
const names = [
  "check-core",
  "check-all-core",
  "rules-for-core",
  "replacement-core",
  "as-of",
  "create",
  "pick-version",
  "upcoming",
  "sources-of",
  "successor-text",
  "rule-versions",
  "rule-match",
  "confidence",
  "consequences",
  "package-maintenance",
  "min-support",
  "result-compat",
  "lookup",
  "predict",
  "data/load",
  "cpe-alias-data",
  "purl-alias-data",
];
const [core, batch, rules, replacement, past, create, pick_, upcoming, sources, successor, versions, match, confidence,
  consequences, maintenance, minSupport, compat, lookup, predict, data, cpe] = await Promise.all(names.map(load));

const rounds = Number(options.fuzz ?? 0);
let state = Number(options.seed);
const random = (limit) => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * limit);
};
const pick = (list) => list[random(list.length)];
const sample = (list, count) => Array.from({ length: Math.min(count, list.length) }, () => pick(list));

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const every = data.BUNDLED_ECOSYSTEMS.flatMap((name) => json(`registry/${name}.json`).rules);

const cases = [];
const record = (fn, args, run) => {
  let answer;
  try {
    const value = run(...structuredClone(args));
    answer = { ok: JSON.stringify(value === undefined ? null : value) };
  } catch (error) {
    answer = { error: error.message };
  }
  cases.push({ fn, args, ...answer });
};

// The committed rules: every optional field, and every rule of the identities that have one.
const wanted = ["replacements", "requires", "releaseLineDeadlines", "endOfLifeMonth", "migration", "noSuccessor",
  "unmaintainedEvidence", "runtimeSupport", "consequences", "releaseDate", "lts", "usage", "x-release-line",
  "x-release-line-deadlines", "estimated", "singleSource"];
const seeds = [
  ...wanted.map((field) => every.find((rule) => field in rule)),
  ...["end-of-extended-support", "end-of-active-support", "scheduled-end-of-life", "removed"].map((event) =>
    every.find((rule) => rule.event === event),
  ),
  every.find((rule) => rule.id.endsWith(".relocated")),
  every.find((rule) => rule.purl === "pkg:github/nodejs/node"),
  every.find((rule) => rule.purl === "pkg:generic/ghc"),
  every.find((rule) => rule.purl === "pkg:pypi/django"),
  every.find((rule) => rule.vers.startsWith("vers:maven/")),
  every.find((rule) => rule.vers.startsWith("vers:deb/") || rule.vers.startsWith("vers:rpm/")),
  every.find((rule) => rule.purl.startsWith("pkg:githubactions/") || rule.ecosystem === "github-actions"),
  every.find((rule) => rule.purl === "pkg:generic/aws-lambda-runtime/nodejs22.x"),
].filter(Boolean);
const identities = new Set(seeds.map((rule) => rule.purl));
// Without the Go rules: their unpatched advisories come from a table that data updates rewrite.
const pool = every.filter((rule) => identities.has(rule.purl) && rule.purl !== "pkg:generic/golang").slice(0, 160);

const fuzz = rounds > 0;
if (!fuzz) {
  const documents = Object.fromEntries(
    data.BUNDLED_ECOSYSTEMS.map((ecosystem) => [
      `registry/${ecosystem}.json`,
      { schemaVersion: "ebb.registry.v2", ecosystem, rules: pool.filter((rule) => rule.ecosystem === ecosystem) },
    ]),
  );
  documents["registry/sources.lock.json"] = { sources: {} };
  documents["registry/github-actions-shas.json"] = { actions: { "actions/checkout": { ["a".repeat(40)]: "v3.0.0" } } };
  cases.push({ fn: "loader", args: [documents] });
  const readSync = (path) => documents[path];
  data.setDataLoader({ readSync, read: async (path) => readSync(path) });
} else cases.push({ fn: "loader", args: [null] });

const subjects = fuzz ? every : pool;
const days = ["2020-01-01", "2026-12-30", "2028-06-01"];

/** Versions around every bound of a rule. */
const around = (rule) => {
  const bounds = rule.vers.slice(rule.vers.indexOf("/") + 1).split("|").map((c) => c.replace(/^[<>=!]+/, ""));
  return [...bounds, ...bounds.map((bound) => `v${bound}`), ...bounds.map((bound) => `${bound}.1`),
    ...bounds.map((bound) => `${bound}-rc1`), "0.0.1", "999.0.0", "1", "", "  ", "abc", "a".repeat(40),
    "1.0.0+build"].map((v) => decodeURIComponent(v.replace(/%(?![0-9a-f]{2})/gi, "%25")));
};
const shapes = (purl) => [purl, purl.toUpperCase().replace("PKG:", "pkg:"), `${purl}?plan=esm&entitlement=active`,
  `${purl}?distro=ubuntu-22.04`, purl.replace("pkg:", "PKG:"), "pkg:npm/none-such", "pkg:bad"];
const nameOf = (rule) => decodeURIComponent(rule.purl.split("/").at(-1));
const contexts = [undefined, {}, { distribution: "Ubuntu", release: "22.04" }, { plan: "esm", entitlement: "inactive" },
  { distribution: 1 }, { nope: "x" }, null, { entitlement: "yes" }];

const queries = (count) => {
  const list = [];
  for (let index = 0; index < count; index++) {
    const rule = pick(subjects);
    const version = pick(around(rule));
    let purl = random(4) ? rule.purl : pick(shapes(rule.purl));
    if (random(10) === 0) purl = nameOf(rule);
    if (random(20) === 0) purl = pick(cpe.cpeAliases)[0];
    if (random(8) === 0 && purl.startsWith("pkg:")) purl = `${rule.purl}@${encodeURIComponent(version)}`;
    const args = { purl };
    if (random(12)) args.version = version;
    if (random(3)) args.asOf = random(3) ? pick([...days, rule.deadline ?? days[0]]) : pick(["2026-02-30", "x", days[1]]);
    if (random(6) === 0) args.context = pick(contexts);
    list.push(args);
  }
  return list;
};

const scale = fuzz ? rounds : 1;
for (const query of queries(500 * scale))
  record("check", [query], ({ purl, version, asOf, ...rest }) =>
    core.check(purl, version, "context" in rest ? { asOf, context: rest.context } : asOf),
  );
for (const rule of sample(subjects, 120 * scale)) {
  const bounds = rule.vers.slice(rule.vers.indexOf("/") + 1);
  const scheme = rule.vers.slice(5, rule.vers.indexOf("/"));
  const range = pick([rule.vers, `vers:${scheme}/*`, `vers:${scheme}/>=0.0.1`, `vers:${scheme}/<999`,
    `vers:${scheme}/>=0.1.0|<${bounds.split("|").at(-1).replace(/^[<>=!]+/, "")}`, "vers:npm/>=1.0.0|<2.0.0",
    "vers:semver/1.0.0", "nope"]);
  const purl = random(8) ? rule.purl : pick(shapes(rule.purl));
  const asOf = random(2) ? pick(days) : undefined;
  record("range", [purl, range, asOf ?? null], (p, r, d) => core.checkRange(p, r, { asOf: d ?? undefined }));
  record("covers", [rule, pick(around(rule))], match.ruleCovers);
  record("coversRange", [rule, range], match.ruleCoversRange);
}
for (let index = 0; index < 6 * scale; index++) {
  const items = sample(queries(8), 12).map(({ purl, version }) => ({ purl, version: version ?? "1" }));
  record("checkAll", [items], (list) => batch.checkAll(list));
}
for (const rule of sample(subjects, 80 * scale)) {
  const purl = random(6) ? rule.purl : pick(shapes(rule.purl));
  const event = random(3) ? null : pick([rule.event, "removed", "nope"]);
  record("rulesFor", [purl, event], (p, e) => rules.rulesFor(p, e === null ? undefined : { event: e }));
}
for (const rule of [...subjects.filter((r) => r.replacement || r.replacements).slice(0, 60), ...sample(subjects, 40 * scale)]) {
  const args = [random(5) ? rule.purl : nameOf(rule), pick(around(rule))];
  record("replacement", args, (p, v) => replacement.replacementFor(p, v));
  record("replacementDetails", args, (p, v) => replacement.replacementFor(p, v, { details: true }));
  record("replacements", args, (p, v) => replacement.replacementsFor(p, v));
}
for (const rule of subjects.filter((r) => r.id.endsWith(".relocated")).slice(0, 20))
  record("replacements", [rule.purl, around(rule)[0]], (p, v) => replacement.replacementsFor(p, v));

// The custom-rule clients carry their rules.
for (let index = 0; index < 150 * scale; index++) {
  const subject = pick(subjects);
  const own = subjects.filter((rule) => rule.purl === subject.purl).slice(0, 8);
  const version = pick(around(subject));
  const purl = random(5) ? subject.purl : pick([nameOf(subject), subject.ecosystem, `${subject.purl}@1.0.0`]);
  const date = pick([...days, subject.deadline ?? days[0], subject.provenance.observedAt]);
  record("asOfCheck", [own, date, purl, version], (r, d, p, v) => past.asOf(d, { rules: r }).check(p, v));
  record("asOfRules", [own, date, purl], (r, d, p) => past.asOf(d, { rules: r }).rulesFor(p));
  const context = random(4) ? undefined : pick(contexts);
  record("created", [own, purl, version, random(4) ? date : null, context ?? null], (r, p, v, d, c) =>
    create.createEbb({ ecosystems: [r] }).check(p, v, { asOf: d ?? undefined, ...(c ? { context: c } : {}) }),
  );
  record("createdOther", [own, purl, version], (r, p, v) => {
    const client = create.createEbb({ ecosystems: [r] });
    return [client.replacementFor(p, v), client.rulesFor(p), client.loadedEcosystems];
  });
  const custom = random(2) ? own : null;
  const lts = random(4) === 0;
  record("supported", [custom, purl, date, lts], (r, p, d, l) =>
    pick_.supportedVersions(p, { asOf: d, ltsOnly: l, ...(r ? { rules: r } : {}) }),
  );
  const within = pick([null, "30d", "2w", "3m", "1y", "400", 45, -1, 1.5, "x", ""]);
  const filters = {
    ...(random(4) ? {} : { purls: [random(2) ? subject.purl : `${subject.purl}@${version}`] }),
    ...(random(4) ? {} : { ecosystem: pick([[subject.ecosystem], ["NPM ", "none"], []]) }),
  };
  record("upcoming", [own, date, within, filters], (r, d, w, f) =>
    upcoming.upcoming({ rules: r, asOf: d, ...(w === null ? {} : { within: w }), ...f }),
  );
  record("sources", [pick([subject.id, ` ${subject.id} `, "nope.x", ""]), random(3) ? null : date, custom], (i, d, r) =>
    sources.sourcesOf(i, { ...(d ? { asOf: d } : {}), ...(r ? { rules: r } : {}) }),
  );
}
for (const id of sample(subjects, 40 * scale).map((rule) => rule.id))
  record("sources", [id, null, null], (i) => sources.sourcesOf(i));
for (const rule of sample(subjects, 40 * scale))
  record("supported", [null, random(4) ? rule.purl : nameOf(rule), pick(days), false], (_, p, d) =>
    pick_.supportedVersions(p, { asOf: d }),
  );

// Pure functions.
for (const rule of subjects) {
  if (rule.replacement) record("successor", [rule.purl, rule.replacement], successor.classifySuccessor);
  record("line", [rule.vers, false], versions.releaseLineFromVers);
  record("line", [rule.vers, true], versions.releaseLineFromVers);
}
const texts = ["none", "No replacement", "apiVersion: v1", "apps/v1", "networking.k8s.io/v1beta1", "pkg:npm/a",
  "pkg:generic/x", "pkg:bad", "npm install got", "@scope/name", "got", "upgrade to express 5", "express5",
  "express v5.x", "Migrate to Amazon Linux service", "something else entirely"];
for (const text of texts)
  for (const purl of ["pkg:npm/express", "pkg:pypi/django", "pkg:maven/a/b", "nope"])
    record("successor", [purl, text], successor.classifySuccessor);
for (const rule of sample(subjects, 150 * scale)) {
  const other = pick(subjects.filter((r) => r.purl === rule.purl));
  record("lineRange", [rule.vers, other.vers], versions.ruleCoversLineRange);
  const tool = rule.provenance.checks?.find((c) => c.tool.startsWith("ebb-gates@"))?.tool;
  const mutated = structuredClone(rule);
  if (tool && random(2)) {
    const entry = pick(mutated.provenance.checks);
    if (random(2)) entry.result = pick(["pass", "fail", "skipped"]);
    else mutated.provenance.checks.splice(random(mutated.provenance.checks.length), 1);
  }
  record("confidence", [mutated], confidence.confidenceOf);
}
for (const rule of subjects.filter((r) => r.consequences))
  for (const asOf of [null, "2020-01-01", "2027-07-29", "2027-08-15", "2030-01-01"])
    record("consequences", [rule, asOf], (r, d) => consequences.evaluateRuleConsequences(r, d ?? undefined) ?? null);
for (const rule of sample(subjects, 30 * scale))
  record("legacy", [rule.id, rule.event, rule.deadline ?? null, pick([null, "month", "day"]), rule.sources],
    (i, e, d, p, s) => consequences.legacyConsequenceMilestones(i, e, d, p ?? undefined, s));
for (const url of ["https://endoflife.date/x", "https://en.wikipedia.org/x", "https://a@Example.COM:8/x", "http://",
  "nope", "mailto:a@b.c", "https://notwikipedia.org"])
  record("official", [url], confidence.isOfficialSource);
for (const version of ["v1", "v1beta2", "v2alpha1", "v0", "1"]) record("kubernetes", [version], versions.kubernetesRuleVersion);
const observation = (kind, observedAt) => ({ kind, observedAt, source: { url: "https://example.com" } });
for (const evidence of [[], [observation("registry-abandoned", "2026-01-01")],
  [observation("feature-complete-with-maintenance", "2026-01-01"), observation("maintainer-ended-maintenance", "2027-01-01")]])
  for (const asOf of [null, "2026-06-01", "bad"])
    record("maintenance", [evidence, asOf], (e, d) => maintenance.classifyPackageMaintenance(e, d ? { asOf: d } : {}));
for (const date of ["2026-01-31", "2024-02-29", "0050-03-01", "9999-12-01"])
  for (const amount of [0, 1, 13, 120]) {
    record("addMonths", [date, amount], upcoming.addMonths);
    record("addDays", [date, amount * 31], upcoming.addDays);
  }
const scan = { root: "r", findings: ["info", "medium", "critical"].flatMap((severity) =>
  ["2026-12-01", "2027-01-01", undefined].map((deadline, index) => ({ ruleId: pool[index].id, severity, summary: "s",
    ...(deadline ? { deadline } : {}) }))) };
for (const span of [0, 30, 3650]) record("minSupport", [scan, span, "2026-12-30"], minSupport.applyMinSupport);
await (async () => {
  for (const date of ["2020-01-01", "2030-01-01"])
    cases.push({ fn: "applyAsOf", args: [scan, date, pool], ok: JSON.stringify(await past.applyAsOf(scan, date, pool)) });
})();

// Answers that read the bundled data.
if (fuzz) {
  for (const file of readdirSync("cases").filter((name) => name.endsWith(".json")))
    for (const { purl, version } of json(join("cases", file)).cases ?? [])
      record("check", [{ purl, version, asOf: days[1] }], (q) => core.check(q.purl, q.version, q.asOf));
  for (const prediction of json("registry/tables/predictions.json").predictions) {
    record("predictions", [prediction.purl], predict.predictions);
    for (const version of [prediction.line, `${prediction.line}.1`, "0.1"])
      record("predictEol", [prediction.purl, version], predict.predictEol);
  }
  for (const rule of sample(subjects, 60 * rounds)) {
    const version = pick(around(rule));
    let found;
    try {
      found = await lookup.lookupProduct(rule.purl, version);
    } catch {
      continue;
    }
    record("fromLookup", [rule.purl, version, pick([...days, null])], (p, v, d) =>
      compat.fromLookupProduct(structuredClone(found), d ?? undefined),
    );
  }
  for (const within of ["1y", "30d"])
    record("upcomingAll", [days[1], within], (asOf, w) => upcoming.upcoming({ asOf, within: w }));
}

// The committed file names a pool rule by its place, and keeps a long answer as its digest.
const places = new Map(fuzz ? [] : pool.map((rule, index) => [JSON.stringify(rule), index]));
const short = (_, value) => {
  const place = value && typeof value === "object" && value.id ? places.get(JSON.stringify(value)) : undefined;
  return place === undefined ? value : { $rule: place };
};
const line = ({ fn, args, ok, error }) => {
  const long = !fuzz && ok?.length > 600;
  const answer = long ? { sha256: createHash("sha256").update(ok).digest("hex") } : { ok, error };
  return `${JSON.stringify({ fn, args, ...answer }, short)}\n`;
};
const head = fuzz ? "" : `${JSON.stringify({ fn: "pool", args: pool })}\n`;
writeFileSync(options.out, head + cases.map(line).join(""));
console.log(`${cases.length} cases in ${options.out}`);
process.exit(0);
