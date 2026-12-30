// Records what the TypeScript reports answer, for crates/ebb/tests/e4_diff.rs to replay.
//   npm run build && node rust/record-e4.mjs                        rewrites the committed cases
//   node rust/record-e4.mjs --fuzz 4 --seed 7 --out /tmp/e4.jsonl   a larger run over all bundled data;
//                                                                   replay with EBB_E4_CASES=/tmp/e4.jsonl
// The committed cases run over their own rules and tables, so a data change cannot break them.
// Answers are recorded as JSON text: the replay compares bytes, key order included.
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";

const { values: options } = parseArgs({
  options: {
    fuzz: { type: "string" },
    seed: { type: "string", default: "1" },
    out: { type: "string", default: "crates/ebb/tests/fixtures/e4.jsonl" },
  },
});

// Never read downloaded data.
process.env.EBB_DATA_DIR = mkdtempSync(join(tmpdir(), "ebb-e4-"));

const load = (name) => import(new URL(`../dist/src/${name}.js`, import.meta.url));
const [recent, stale, countdown, forecast, timeline, diff, decision, chokepoints, tree, graph, compat, clean, semver,
  python, data] = await Promise.all(
  ["recent", "stale", "countdown", "forecast", "timeline", "diff", "decision-diff", "chokepoints", "dependency-tree",
    "dependency-graph", "compat", "first-clean-version", "dependency-tree/semver-range", "dependency-tree/python",
    "data/load"].map(load),
);

const rounds = Number(options.fuzz ?? 0);
const fuzz = rounds > 0;
/** `committed` cases in the committed file, `each` per round of a fuzz run. */
const times = (each, committed) => (fuzz ? each * rounds : committed);
let state = Number(options.seed);
const random = (limit) => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * limit);
};
const pick = (list) => list[random(list.length)];
const sample = (list, count) => Array.from({ length: Math.min(count, list.length) }, () => pick(list));
const some = (object, odds = 2) => (random(odds) ? {} : object);

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const every = data.BUNDLED_ECOSYSTEMS.flatMap((name) => json(`registry/${name}.json`).rules);

const cases = [];
const record = async (fn, args, run) => {
  let answer;
  try {
    const value = await run(...structuredClone(args));
    answer = { ok: JSON.stringify(value === undefined ? null : value) };
  } catch (error) {
    answer = { error: error.message };
  }
  cases.push({ fn, args, ...answer });
};

const wanted = ["releaseLineDeadlines", "endOfLifeMonth", "consequences", "x-release-line-deadlines", "estimated",
  "replacement", "x-ruby"];
const seeds = [
  ...wanted.flatMap((field) => every.filter((rule) => field in rule).slice(0, 3)),
  ...every.filter((rule) => rule.purl === "pkg:pypi/django").slice(0, 8),
  ...every.filter((rule) => rule.purl === "pkg:github/nodejs/node").slice(0, 6),
  ...every.filter((rule) => rule.purl === "pkg:generic/aws-lambda-runtime/nodejs22.x"),
].filter((rule) => rule.purl !== "pkg:generic/golang");
const pool = [...new Map(seeds.map((rule) => [rule.id, rule])).values()].slice(0, 40);
const subjects = fuzz ? every : pool;

const documents = Object.fromEntries(
  data.BUNDLED_ECOSYSTEMS.map((ecosystem) => [
    `registry/${ecosystem}.json`,
    {
      schemaVersion: "ebb.registry.v2",
      ecosystem,
      ...(ecosystem === "npm" ? { freshness: { maxReviewAgeDays: 90 } } : {}),
      rules: pool.filter((rule) => rule.ecosystem === ecosystem),
    },
  ]),
);
documents["registry/sources.lock.json"] = { sources: {} };
documents["registry/github-actions-shas.json"] = { actions: {} };
cases.push({ fn: "loader", args: [fuzz ? null : documents] });
if (!fuzz) {
  const readSync = (path) => documents[path];
  data.setDataLoader({ readSync, read: async (path) => readSync(path) });
}

const days = ["2019-02-28", "2025-01-31", "2026-12-30", "2027-08-31", "2028-02-29"];
const day = () => (random(4) ? pick(days) : (pick(subjects).deadline ?? days[2]));
const spans = [undefined, "30d", "2w", "3m", "1y", " 45 ", "24M", "400", 45, 0, -1, 1.5, "x", ""];
const nameOf = (rule) => decodeURIComponent(rule.purl.split("/").at(-1));
const around = (rule) => {
  const bounds = rule.vers.slice(rule.vers.indexOf("/") + 1).split("|").map((c) => c.replace(/^[<>=!]+/, ""));
  return [...bounds, ...bounds.map((b) => `${b}.1`), "0.0.1", "999.0.0", "1", "", "abc"].map((v) =>
    decodeURIComponent(v.replace(/%(?![0-9a-f]{2})/gi, "%25")),
  );
};
const own = (rule) => subjects.filter((other) => other.purl === rule.purl).slice(0, 8);

// recent and stale
for (let index = 0; index < times(150, 60); index++) {
  const subject = pick(subjects);
  const custom = random(2) ? sample(subjects, 20) : fuzz && random(3) ? null : sample(subjects, 20);
  const args = {
    asOf: random(20) ? day() : "2026-02-30",
    ...some({ within: pick(spans) }, 3),
    ...some({ ecosystem: pick([subject.ecosystem, ["NPM ", "none"], [], [subject.ecosystem, "python"]]) }, 3),
    ...some({ purls: [pick([subject.purl, `${subject.purl}@${around(subject)[0]}`, "nope"])] }, 3),
    ...(custom ? { rules: custom } : {}),
  };
  await record("recent", [args], (a) => recent.recent(a));
}
for (let index = 0; index < times(80, 24); index++) {
  const rules = random(3) ? sample(subjects, 12) : undefined;
  const registries = random(4)
    ? undefined
    : [{ schemaVersion: "ebb.registry.v2", ecosystem: "npm", freshness: { maxReviewAgeDays: 30 },
        rules: sample(subjects, 6) }];
  const args = {
    asOf: random(20) ? day() : "x",
    ...(rules ? { rules } : fuzz && random(4) === 0 ? {} : { rules: sample(subjects, 30) }),
    ...(registries ? { registries } : {}),
    ...some({ olderThan: pick(spans) }, 3),
    ...some({ soonWithin: pick(spans) }, 3),
    ...some({ maxReviewAgeDays: pick([1, 200, 0, 1.5, { npm: 10, python: 500 }]) }, 3),
  };
  let result;
  await record("stale", [args], (a) => (result = stale.stale(a)));
  if (cases.at(-1).ok !== undefined && index % 4 === 0) {
    await record("staleText", [result], (r) => [stale.formatStaleText(r), stale.formatStaleIssueBody(r),
      stale.formatStaleIssueTitle(r), stale.staleBadgeEndpoint(r)]);
  }
}
for (let index = 0; index < times(40, 20); index++) {
  const value = pick([...spans.filter((s) => s !== undefined), "1m", "13m", "2y"]);
  await record("daySpan", [value, day()], (v, d) => stale.parseDaySpan(v, "olderThan", d));
  await record("staleOn", [day(), pick([1, 30, 365, 0, 2.5])], stale.staleOn);
}

// forecast and countdown
for (let index = 0; index < times(100, 24); index++) {
  const rules = sample(subjects, 10);
  const findings = sample(rules, 6).map((rule, at) => ({
    id: `f${at}`,
    ruleId: random(5) ? rule.id : `unlisted.${at}`,
    detector: "npm",
    title: pick([rule.title, "Same title"]),
    summary: "s",
    severity: rule.severity,
    location: { path: `p/${at}`, ...some({ line: at + 1 }) },
    ...some({ version: pick(around(rule)) }),
    ...some({ deadline: day() }),
    sources: random(2) ? rule.sources : [],
  }));
  const today = random(20) ? day() : "no";
  let result;
  await record("forecast", [{ root: "r", findings }, rules, today, pick([null, 1, 6, 12, 36])], (s, r, d, m) =>
    (result = forecast.buildForecast(s, r, d, m ?? undefined)));
  if (cases.at(-1).ok === undefined) continue;
  await record("forecastText", [result], forecast.renderForecastText);
  const now = Date.parse(`${today}T00:00:00Z`) + random(90_000_000);
  const limit = pick([null, 1, 3, 0]);
  let rows;
  await record("rows", [result, now, limit], (f, n, l) =>
    (rows = countdown.buildCountdownRows(f, { now: n, ...(l === null ? {} : { limit: l }) })));
  const items = findings.map((f) => ({ ruleId: f.ruleId, deadline: f.deadline ?? today,
    ...some({ title: f.title }), ...some({ purl: f.location.path }) }));
  await record("upcomingRows", [items, now, limit], (i, n, l) =>
    countdown.buildCountdownRowsFromUpcoming(i, { now: n, ...(l === null ? {} : { limit: l }) }));
  const render = { ...some({ asOf: today }), ...some({ barWidth: pick([0, 1, 7.9, 40]) }), color: random(2) === 0 };
  await record("render", [rows, render], countdown.renderCountdown);
  await record("renderJson", [rows, now], countdown.renderCountdownJson);
}
for (const seconds of [-86400 * 37, -86400, -1, 0, 59, 86400 * 30 - 1, 86400 * 30, 86400 * 180, 86400 * 181, 86400 * 900])
  await record("countdown", [seconds], (s) => [countdown.formatCountdown(s), countdown.countdownColor(s)]);

// timeline
for (const rule of fuzz ? sample(every, 600 * rounds) : pool.slice(0, 40)) {
  const purl = random(5) ? rule.purl : pick([nameOf(rule), `${rule.purl}@${encodeURIComponent(around(rule)[0])}`, "pkg:bad"]);
  const version = random(10) ? pick(around(rule)) : null;
  const asOf = random(20) ? day() : "2026-13-01";
  await record("timeline", [purl, version, asOf, null], (p, v, d) => timeline.timeline(p, v ?? undefined, { asOf: d }));
  await record("timeline", [purl, version, asOf, own(rule)], (p, v, d, r) =>
    timeline.timeline(p, v ?? undefined, { asOf: d, rules: r }));
}

// diff and decision diff
const mutate = (rules) =>
  structuredClone(rules)
    .filter(() => random(8))
    .map((rule) => {
      const change = random(14);
      if (change === 0) rule.deadline = day();
      if (change === 1) delete rule.deadline;
      if (change === 2) rule.severity = pick(["low", "critical"]);
      if (change === 3) rule.vers = `${rule.vers}|>=999`;
      if (change === 4) rule.id = `${rule.id}.renamed`;
      if (change === 5) Object.assign(rule, { id: `${rule.id}.2`, "x-renamed-from": rule.id, title: "Renamed" });
      if (change === 6) rule.sources.push({ title: "t", url: "https://example.com/n", accessedAt: days[0] });
      if (change === 7) rule.provenance.reviewedAt = day();
      if (change === 8) rule.replacement = pick(["pkg:npm/a", "none"]);
      if (change === 9) delete rule.summary;
      if (change === 10) rule.event = "removed";
      return rule;
    });
for (let index = 0; index < times(60, 8); index++) {
  const before = sample(subjects, fuzz ? 14 : 7);
  const after = [...mutate(before), ...sample(subjects, 3)];
  const filter = some({ ecosystem: pick([before[0].ecosystem, [before[0].ecosystem, "npm"], []]) }, 4);
  let result;
  await record("diffRules", [before, after, filter], (a, b, o) => (result = diff.diffRules(a, b, o)));
  await record("diffText", [result, random(2) === 0], (r, color) =>
    [diff.formatDiffMarkdown(r), diff.formatDiffText(r, { color })]);
  const target = () => pick([before, after, { rules: before, manifest: { version: "1.0" } },
    { files: { "registry/npm.json": { rules: after } } }, { manifest: { schemaVersion: "v1" } }, {}]);
  await record("diff", [target(), target()], (a, b) => diff.diff(a, b));
}
if (fuzz) {
  await record("diff", ["bundled", "2026-06-01"], (a, b) => diff.diff(a, b));
  await record("diff", ["2025-01-01", "active"], (a, b) => diff.diff(a, b));
}
const contexts = [undefined, {}, { distribution: "ubuntu", release: "22.04" }, { plan: "esm", entitlement: "active" }];
for (let index = 0; index < times(60, 16); index++) {
  const rule = pick(subjects.filter((r) => r.purl.startsWith("pkg:")));
  const document = (rules) => ({
    schemaVersion: "ebb.registry.v2",
    ecosystem: rule.ecosystem,
    rules: rules.filter((r) => r.ecosystem === rule.ecosystem),
  });
  const before = own(rule);
  const args = {
    purl: random(8) ? rule.purl : nameOf(rule),
    version: pick(around(rule)),
    from: day(),
    to: day(),
    ...some({ context: pick(contexts) }),
    snapshots: {
      from: document(random(5) ? before : []),
      to: fuzz && random(4) === 0 ? "bundled" : document(mutate(before)),
    },
  };
  let result;
  await record("decision", [args], (a) => (result = decision.decisionDiff(a)));
  if (cases.at(-1).ok !== undefined) await record("decisionText", [result], decision.formatDecisionDiffText);
}

// Dependency trees, first clean releases and chokepoints.
const names = { npm: ["a", "b", "c", "@s/d"], pypi: ["a", "b", "c", "d"], cargo: ["a", "b", "c", "d"] };
const versions = {
  npm: ["0.0.1", "0.2.0", "1.0.0", "1.2.3", "2.0.0-rc.1", "2.0.0", "10.0.0+x", "bad"],
  pypi: ["0.1", "1.0", "1.2.3", "2.0rc1", "2.0", "2.0.post1", "10.0", "bad"],
  cargo: ["0.0.1", "0.2.0", "1.0.0", "1.2.3", "2.0.0-rc.1", "2.0.0", "10.0.0+x", "bad"],
};
const ranges = {
  npm: ["*", "", "1", "^1.0.0", "~1.2", ">=1 <2", "1.x || >=2.0.0-rc.0", "1.0.0 - 2", "<=1.2", ">1", "v1.2.3", "^0.2",
    "0.x", "~>1.0", ">= 1.2.3", "workspace:*", "^2.0.0-rc.0", "<", "=1.2", "^9007199254740991"],
  pypi: ["", ">=1.0", "==1.2.*", "~=1.2", "!=2.0,>1", "<2", "===2.0", ">=2.0rc1", "@ url"],
  cargo: ["*", "1", "^1.2", "~0.2", ">=1, <2", "=1.2", "<=1", ">1", "0.0", "1.x", "v1", "^0.0.1", "2.0.0-rc.1"],
};
const markers = ['python_version >= "3.8"', 'sys_platform == "win32"', 'extra == "test"', '"linux" in sys_platform',
  '(os_name == "nt" or python_version < "3") and sys_platform != "win32"', 'python_version not in "2.7 3.0"', "bad ((",
  'platform_machine == "x86_64" or extra == "x"', 'sys_platform >= "a"', 'python_version ~= "3.10"'];
const environments = [{}, { python_version: "3.11" }, { python_version: "3.11", sys_platform: "linux", os_name: "posix" },
  { sys_platform: "win32", platform_machine: "x86_64" }];
const published = () => pick([null, "2019-01-01", "2024-05-01", "2025-06-01", "2027-01-01", "2030-01-01"]);
const cargoData = () => ({
  features: pick([{ default: ["x"], x: ["b/y", "c?/z", "dep:d"] }, { default: [] }, { y: ["default"] }]),
  dependencies: sample(names.cargo, 3).map((name) =>
    [name, pick(ranges.cargo), pick(["", "", "d"]), random(3) === 0, random(8) === 0, random(2) === 0,
      sample(["y", "z"], random(3))]),
});
const release = (registry, version) => {
  const requirements = random(12) === 0 ? null : registry === "pypi"
    ? sample(names.pypi, random(4)).map((name) =>
        pick([name, `${name} ${pick(ranges.pypi)}`, `${name} (${pick(ranges.pypi)})`, `${name}[x]`, "!bad"]) +
        (random(3) ? "" : `; ${pick(markers)}`))
    : Object.fromEntries(sample(names[registry], random(4)).map((name) => [name, pick(ranges[registry])]));
  return {
    version,
    published: published(),
    requirements,
    ...(random(6) ? {} : { omissions: [["z *", "npm-peer"], ["a 1", pick(["npm-optional", "other"])]] }),
    ...(registry === "cargo" && random(2) ? { cargo: cargoData() } : {}),
  };
};
const purlOf = (registry, name) => tree.dependencyPurl(registry, name);
const catalog = (registry) =>
  Object.fromEntries(names[registry].map((name) =>
    [purlOf(registry, name), sample(versions[registry], 1 + random(5)).map((v) => release(registry, v))]));
const memory = (releases) => ({ lookup: async () => null, releases: async (purl) => releases[purl] ?? [] });
for (let index = 0; index < times(240, 90); index++) {
  const registry = pick(["npm", "pypi", "cargo"]);
  const releases = catalog(registry);
  const root = purlOf(registry, pick(names[registry]));
  const args = {
    asOf: pick(["2025-01-01", "2028-01-01"]),
    ...some({ range: pick(ranges[registry]) }),
    ...(registry === "pypi" ? { pythonEnvironment: pick(environments) } : {}),
    ...some({ maxDepth: pick([0, 1, 2, 33]) }, 5),
    ...some({ maxNodes: pick([1, 2, 3]) }, 6),
    ...some({ maxRequirements: pick([0, 1, 4]) }, 6),
  };
  let result;
  await record("tree", [releases, root, args], async (r, p, o) => (result = await tree.resolveTreeAtDate(memory(r), p, o)));
  if (cases.at(-1).ok !== undefined && result.root) {
    const lines = Object.keys(releases).flatMap((purl) =>
      ["0.0", "0.2", "1", "2", "10"].map((line) => ({ purl, line, state: pick(["active", "quiet", "superseded"]),
        date: "2024-01-01", url: "https://example.com", observed: "2025-01-01" })));
    await record("introducers", [result.root, sample(lines, 14)], chokepoints.oldLineIntroducers);
  }
  if (index % 2 === 0) {
    const { range: _, ...rest } = args;
    const dependency = purlOf(registry, pick(names[registry]));
    await record("firstClean", [releases, root, { ...rest, dependency }], (r, p, o) =>
      clean.findFirstCleanVersion(memory(r), p, o));
  }
}
for (const registry of ["npm", "cargo"])
  for (const range of [...ranges[registry], ">= 1 < 2", "1.2.x", "~x", "^x", "x", ">x", "*.1", "1.0.0 1.2.3"])
    await record("semverRange", [range, registry === "cargo"], (r, c) => {
      const match = semver.semverRange(r, c);
      return match ? [...versions[registry], "1.2.3-a", "0.0.0", "3.0.0"].filter((v) => v !== "bad").map((v) => match(v)) : null;
    });
for (const marker of markers)
  for (const environment of environments)
    await record("marker", [marker, environment], (m, e) => python.pythonMarker(m, e) ?? null);

// Dependency graph files, whole and damaged.
const graphFile = (blocks, minor, damage) => {
  const parts = blocks.map((entries) => {
    const raw = Buffer.from(JSON.stringify(entries));
    return { first: entries[0][0], raw: raw.length, bytes: deflateSync(raw) };
  });
  const directory = deflateSync(JSON.stringify({ blocks: parts.map((p) => [p.first, p.bytes.length, p.raw]) }));
  const header = Buffer.alloc(16);
  header.write("EBDG");
  header[4] = 1;
  header[5] = minor;
  header.writeUInt32BE(directory.length, 8);
  const file = Buffer.concat([header, directory, ...parts.map((p) => p.bytes)]);
  file.writeUInt32BE(file.length, 12);
  damage(file);
  return file.toString("base64");
};
const opened = (bytes) => {
  const file = Buffer.from(bytes, "base64");
  return graph.openDependencyGraph({ size: file.length, read: async (at, length) => file.subarray(at, at + length) });
};
for (let index = 0; index < times(60, 40); index++) {
  const history = [{ version: "1.0.0", published: "2024-01-01", requirements: { b: "*" } }];
  const entry = (name, line) => [`pkg:npm/${name}\t${line}`, `${line}.0.0`, { b: "^1" }, ...(random(2) ? [history] : [])];
  const blocks = [[entry("a", "1"), entry("a", "2")], [entry("a", "3"), entry("b", "1")], [entry("c", "1")]];
  if (random(5) === 0) blocks[1][1] = pick([["pkg:npm/a\t1", "1.0.0", {}], ["pkg:npm/b\t1", "2.0.0", {}], [1], "x"]);
  if (random(6) === 0) blocks[0][0] = [...blocks[0][0].slice(0, 3), [{ version: 1 }]];
  const at = random(400);
  const bytes = graphFile(blocks, pick([0, 1, 1]), (file) => {
    if (random(3) === 0) file[at % file.length] ^= 1 + random(200);
  });
  const purl = pick(["pkg:npm/a", "pkg:npm/b", "pkg:npm/c", "pkg:npm/d", "x"]);
  await record("graph", [bytes, purl, pick(["1", "2", "3", "x"])], async (b, p, line) => {
    const found = await opened(b);
    return [await found.lookup(p, line), found.releases ? await found.releases(p) : null];
  });
}

// Compatibility over explicit tables, and over the bundled ones in a fuzz run.
const bundledTables = compat.bundledCompatibilityTables();
const shipped = fuzz
  ? bundledTables
  : bundledTables.map((table) => ({ ...table, rows: table.rows.filter((_, at) => at % 23 === 0) }));
const edited = structuredClone(shipped.map((table) => ({ ...table, rows: sample(table.rows, 6) })));
for (const table of edited)
  for (const row of [...table.rows]) {
    const change = random(6);
    if (change === 0) table.rows.push({ ...row, withdrawn: true, revision: "2" });
    if (change === 1) table.rows.push({ ...row, kind: row.kind === "documented" ? "declared" : "documented" });
    if (change === 2) table.rows.push({ ...row, revision: "r2", supersedes: row.id ?? "r1", note: "new" });
    if (change === 3)
      table.rows.push({ ...row, id: undefined, requires: row.requires.map((r) => ({ ...r, vers: `${r.vers.split("/")[0]}/<0.1` })) });
    if (change === 4) Object.assign(row, { effectiveFrom: "2026-01-01", effectiveTo: "2027-01-01", observedAt: "2026-06-01" });
  }
const tableSets = { shipped, edited: JSON.parse(JSON.stringify(edited)) };
cases.push({ fn: "tables", args: [fuzz ? { shipped: null, edited: tableSets.edited } : tableSets] });
const readers = Object.fromEntries(Object.entries(tableSets).map(([k, t]) => [k, compat.createCompatibilityReader(t)]));
const boundsOf = (vers) => vers.slice(vers.indexOf("/") + 1).split("|").map((c) => c.replace(/^[<>=!]+/, ""));
const versionNear = (vers) => {
  const bound = pick(boundsOf(vers));
  return bound === "*" ? "1.0.0" : decodeURIComponent(pick([bound, bound, `${bound}.1`, `${bound}-rc1`, "0.1", "999"]));
};
const extra = () => some({
  ...some({ evidence: pick(["all", "documented", "declared"]) }),
  ...some({ scope: pick(["runtime", "*", "linux", "cu121"]) }),
  ...some({ asOf: pick(["2026-07-01", "2030-01-01", "x", null]) }, 3),
  ...some({ observedAt: pick(["2026-01-01", "2027-01-01"]) }, 4),
}, 3);
for (let index = 0; index < times(900, 280); index++) {
  const set = random(4) ? "shipped" : "edited";
  const rows = tableSets[set].flatMap((t) => t.rows);
  const row = pick(rows);
  if (!row) continue;
  const reader = readers[set];
  const needed = pick(row.requires);
  const subject = row.subject;
  const version = versionNear(row.subjectVers);
  const runtime = needed.purl;
  const runtimeVersion = versionNear(needed.vers);
  const filters = extra();
  await record("requirements", [set, subject, version], (_, p, v) => reader.requirementsOf(p, v));
  const passed = random(2) ? null : filters;
  await record("supports", [set, subject, version, runtime, runtimeVersion, passed], (_, p, v, r, rv, o) =>
    o === null ? reader.supports(p, v, r, rv) : reader.supports(p, v, r, rv, o));
  await record("resolve", [set, { subject, version, runtime, runtimeVersion, ...filters }], (_, q) => reader.resolve(q));
  if (index % 5 === 0)
    await record("first", [set, subject, runtime, runtimeVersion, passed], (_, p, r, rv, o) =>
      o === null ? reader.firstSupporting(p, r, rv) : reader.firstSupporting(p, r, rv, o));
  const axes = [{ purl: runtime, version: runtimeVersion },
    ...row.requires.filter(() => random(2)).map((r) => ({ purl: r.purl, version: versionNear(r.vers) }))];
  const joint = pick([
    { subject, version, runtimes: axes, ...filters },
    { subject, version, runtime: axes[0], ...some({ server: axes.at(-1) }), ...filters },
    { subject, version, runtimes: axes, extraAxes: [], ...filters },
  ]);
  await record("joint", [set, joint], (_, q) => reader.supports(q));
}
for (let index = 0; index < times(200, 60); index++) {
  const set = random(4) ? "shipped" : "edited";
  const rows = tableSets[set].flatMap((t) => t.rows);
  const gpu = rows.filter((r) => r.id?.startsWith("gpu-compatibility."));
  const framework = gpu.filter((r) => r.subject.startsWith("pkg:pypi/"));
  if (framework.length) {
    const row = pick(framework);
    const value = (name, fallback) => {
      const found = row.requires.find((r) => r.purl.endsWith(name));
      return found ? versionNear(found.vers) : fallback;
    };
    const query = { subject: row.subject, version: versionNear(row.subjectVers), os: pick(["linux", "linux", "windows", "mac"]),
      ...some({ build: pick([row.scope, "cpu", "cu999"]) }), ...some({ cuda: value("cuda", "12.1") }, 3),
      ...some({ cudnn: value("cudnn", "8.1") }, 4), ...some({ driver: pick(["400", "525.60.13", "535.54", "600", "x"]) }) };
    await record("joint", [set, query], (_, q) => readers[set].supports(q));
  }
  const skew = rows.filter((r) => r.subject === "pkg:generic/kube-apiserver" || r.requires.some((q) => q.purl.includes("kube")));
  if (skew.length) {
    const component = () => {
      const row = pick(skew);
      const needed = pick(row.requires);
      return random(2) ? { purl: needed.purl, version: versionNear(needed.vers) }
        : { purl: row.subject, version: versionNear(row.subjectVers) };
    };
    const server = () => pick(["1.29", "1.30.2", "v1.31.0", "1.32.1+x", "1.33.0-rc.1", "1.28", "2.0", "x"]);
    const query = { apiServers: random(10) ? [server(), ...(random(2) ? [{ purl: "pkg:generic/kube-apiserver", version: server() }] : []),
      ...sample(["1.30", "1.31"], random(2))] : [], components: Array.from({ length: random(4) }, component), ...extra() };
    await record("joint", [set, query], (_, q) => readers[set].supports(q));
  }
}
await record("replay", [[
  { observedAt: "2027-01-01", tables: tableSets.edited },
  { observedAt: "2026-01-01", asOf: "2026-06-01", tables: tableSets.shipped },
], { subject: tableSets.shipped[1].rows[0]?.subject ?? "pkg:npm/a", version: "1.0.0", runtime: "pkg:generic/nodejs",
  runtimeVersion: "22.0.0" }], compat.replayEvidence);
if (fuzz)
  for (const file of readdirSync("cases").filter((name) => name.endsWith(".json")))
    for (const { purl, version } of json(join("cases", file)).cases ?? [])
      await record("timeline", [purl, version, days[2], null], (p, v, d) => timeline.timeline(p, v, { asOf: d }));

// The committed file names a pool rule by its place, and keeps a long answer as its digest.
const places = new Map(fuzz ? [] : pool.map((rule, index) => [JSON.stringify(rule), index]));
const short = (_, value) => {
  const place = value && typeof value === "object" && value.id ? places.get(JSON.stringify(value)) : undefined;
  return place === undefined ? value : { $rule: place };
};
const line = ({ fn, args, ok, error }) => {
  const long = !fuzz && ok?.length > 400;
  const answer = long ? { sha256: createHash("sha256").update(ok).digest("hex") } : { ok, error };
  return `${JSON.stringify({ fn, args, ...answer }, short)}\n`;
};
const head = fuzz ? "" : `${JSON.stringify({ fn: "pool", args: pool })}\n`;
writeFileSync(options.out, head + cases.map(line).join(""));
console.log(`${cases.length} cases in ${options.out}`);
process.exit(0);
