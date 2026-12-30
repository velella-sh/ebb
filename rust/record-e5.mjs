// Records what the TypeScript format modules answer, for crates/ebb/tests/e5_diff.rs to replay.
//   npm run build && node rust/record-e5.mjs                        rewrites the committed cases
//   node rust/record-e5.mjs --fuzz 4 --seed 7 --out /tmp/e5.jsonl   a larger run over the bundled data;
//                                                                   replay with EBB_E5_CASES=/tmp/e5.jsonl
// The committed cases run over their own rules, recorded in the first line, so a data change cannot break them.
// Answers are recorded as JSON text: the replay compares bytes, key order included.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: {
    fuzz: { type: "string" },
    seed: { type: "string", default: "1" },
    out: { type: "string", default: "crates/ebb/tests/fixtures/e5.jsonl" },
  },
});

// Never read downloaded data.
process.env.EBB_DATA_DIR = mkdtempSync(join(tmpdir(), "ebb-e5-"));
const repository = process.cwd();
const out = resolve(options.out);

const load = (name) => import(new URL(`../dist/src/${name}.js`, import.meta.url));
const [data, sbom, cle, openeox, cleExport, ical, producer, validate, grype, trivy, merge, lint] = await Promise.all(
  ["data/load", "sbom/index", "cle/index", "openeox/index", "export/cle", "export/ical", "conformance/producer",
    "validate/cli", "bridge/grype", "bridge/trivy", "bridge/merge", "rule-lint"].map(load),
);
const conformance = await load("conformance/cli");

const rounds = Number(options.fuzz ?? 0);
const fuzz = rounds > 0;
const scale = fuzz ? rounds : 1;
let state = Number(options.seed);
const random = (limit) => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * limit);
};
const pick = (list) => list[random(list.length)];
const sample = (list, count) => Array.from({ length: Math.min(count, list.length) }, () => pick(list));
const chance = (n) => random(n) === 0;

const json = (path) => JSON.parse(readFileSync(join(repository, path), "utf8"));
const read = (path) => readFileSync(join(repository, path), "utf8");
const every = data.BUNDLED_ECOSYSTEMS.flatMap((name) => json(`registry/${name}.json`).rules);
const vectors = (name) => json(`conformance/vectors/${name}.json`);

const cases = [];
const answer = (run) => {
  try {
    const value = run();
    return { ok: typeof value === "string" ? value : JSON.stringify(value === undefined ? null : value) };
  } catch (error) {
    // A TypeError or RangeError of the engine is a crash on unexpected input, not a designed message.
    return error instanceof TypeError ? { crash: error.message } : { error: error.message };
  }
};
const record = (fn, args, run) => cases.push({ fn, args, ...answer(() => run(...structuredClone(args))) });

// The committed rules.
const seeds = ["pkg:npm/request", "pkg:generic/node", "pkg:pypi/django", "pkg:generic/python", "pkg:generic/php",
  "pkg:npm/express", "pkg:generic/debian", "pkg:generic/ubuntu"];
const vectorRules = vectors("sbom").flatMap((vector) => vector.rules ?? []);
const pool = [...new Map([
  ...every.filter((rule) => seeds.includes(rule.purl)).slice(0, 60),
  ...every.filter((rule) => rule.replacements && rule.deadline).slice(0, 8),
  every.find((rule) => rule.event === "scheduled-end-of-life"),
  every.find((rule) => rule.event === "end-of-active-support"),
  every.find((rule) => rule.event === "end-of-extended-support"),
  every.find((rule) => rule["x-cle"]?.terminal),
  every.find((rule) => rule["x-cle"]?.supersession),
  every.find((rule) => rule.unmaintainedEvidence),
  ...vectorRules,
].filter(Boolean).map((rule) => [rule.id, rule])).values()];
const subjects = fuzz ? every : pool;

if (!fuzz) {
  const documents = Object.fromEntries(data.BUNDLED_ECOSYSTEMS.map((ecosystem) => [
    `registry/${ecosystem}.json`,
    { schemaVersion: "ebb.registry.v2", ecosystem, rules: pool.filter((rule) => rule.ecosystem === ecosystem) },
  ]));
  documents["registry/sources.lock.json"] = { sources: {} };
  documents["registry/github-actions-shas.json"] = { actions: {} };
  cases.push({ fn: "loader", args: [documents] });
  const readSync = (path) => documents[path];
  data.setDataLoader({ readSync, read: async (path) => readSync(path) });
} else cases.push({ fn: "loader", args: [null] });

// Mutations of a parsed document, and of its text.
const odd = () => pick([null, true, 0, -1, 1.5, 1e21, "", "x", "é✓ 𝔘", "a/b~c", "<>&\u2028", "2026-02-30",
  "2026-12-30", "pkg:npm/request", "pkg:bad", [], [1], {}, { a: 1 }, ["x", "x"], "__proto__"]);
const nodes = (value, found = []) => {
  if (value && typeof value === "object") {
    found.push(value);
    for (const child of Object.values(value)) nodes(child, found);
  }
  return found;
};
const mutate = (document) => {
  const copy = structuredClone(document);
  for (let step = random(3) + 1; step > 0; step--) {
    const node = pick(nodes(copy));
    if (!node) break;
    const key = pick(Object.keys(node));
    const action = random(6);
    if (key === undefined) node[Array.isArray(node) ? 0 : pick(["extra", "10", "2", "cpe", "purl"])] = odd();
    else if (action === 0) Array.isArray(node) ? node.splice(key, 1) : delete node[key];
    else if (action === 1) node[key] = odd();
    else if (action === 2) Array.isArray(node) ? node.push(structuredClone(node[key])) : (node[pick(["extra", "7", "ключ"])] = node[key]);
    else if (action === 3 && typeof node[key] === "string") node[key] += pick([" ", "é", "/", "@1", "\n", "#"]);
    else if (action === 4 && !Array.isArray(node)) delete node[key];
    else node[key] = odd();
  }
  return copy;
};
const garble = (text) => {
  let result = text;
  for (let step = random(2) + 1; step > 0; step--) {
    const at = random(result.length + 1);
    const action = random(4);
    const insert = pick(["{", "}", "[", "]", ",", ":", '"', "\\", "é", "𝔘", "\n", "\u0001", "01", "-", "1.", "2e", "nul",
      "x", " ", "\\u12", "'", "\ufeff"]);
    if (action === 0) result = result.slice(0, at);
    else if (action === 1) result = result.slice(0, at) + result.slice(at + 1 + random(5));
    else result = result.slice(0, at) + insert + result.slice(action === 2 ? at : at + 1);
  }
  // A lone surrogate cannot be written to the recording or held by Rust.
  return result.toWellFormed();
};

// JSON text: what parses, what stringifies and what V8 says about the rest.
const samples = ['{"a":[1,2.50,-0,1e400,12345678901234567890,1E-7],"b":{"10":1,"2":2,"é":"\\u0001\\u2028𝔘"}}',
  "[]", "{}", '"x"', "1", "true", "null", "", " ", "{", "[1,]", '{"a":1,}', "01", "tru", '{"a" 1}', "[1 2]",
  '{"a":1 "b":2}', "{'a':1}", "undefined", "NaN", "\ufeff{}", '"abc', '"\\x"', '"\\u12g4"', "-", "1.", "1e+", "{} {}",
  `{"long":"${"é".repeat(40)}", x}`, `[${"1,".repeat(30)}?]`, "[\r\n1,\r\n?]"];
for (const text of [...samples, ...samples.flatMap((s) => Array.from({ length: 6 * scale }, () => garble(s)))])
  record("json", [text], (t) => `${JSON.stringify(JSON.parse(t), null, 2)}`);

// URLs.
const parts = ["https://", "http://", "HTTPS:", "file://", "mailto:", "a+b:", "", "//", "user:pw@", "@", "Example.COM",
  "[::1]", "[x]", "a b", ":443", ":80", ":8080", ":x", ":99999", "/", "/a/../b/./c", "/é✓", " ", "%2e%2E", "?q=a b'", "#f <",
  "\\", "exa%41mple.com", "a..b", "."];
for (let index = 0; index < 400 * scale; index++) {
  const text = Array.from({ length: random(5) + 1 }, () => pick(parts)).join("");
  record("url", [text], (t) => (URL.canParse(t) ? new URL(t).href : null));
}

// SBOMs: read, check and enrich, then enrich the result again.
const releases = () => {
  const rule = pick(subjects);
  const bound = rule.vers.slice(rule.vers.indexOf("/") + 1).split("|")[0].replace(/^[<>=!]+/, "");
  const version = pick([bound, `${bound}.1`, "0.0.1", "999.0.0", "1.0.0", ""]);
  return { rule, purl: pick([rule.purl, rule.purl, `${rule.purl}@${version}`, "pkg:npm/none-such", "pkg:bad"]), version };
};
const component = (depth) => {
  const { purl, version } = releases();
  const result = { type: "library", name: pick(["a", "é✓", "name/with~slash"]) };
  if (!chance(8)) result.purl = purl;
  else result.cpe = pick(["cpe:2.3:a:nodejs:node.js:18.0.0:*:*:*:*:*:*:*", "cpe:2.3:a:nodejs:node.js:*:*:*:*:*:*:*:*", "x"]);
  if (!chance(5)) result.version = version;
  if (chance(4)) result.properties = [{ name: "keep", value: "v" }];
  if (chance(5)) result.externalReferences = [{ type: pick(["evidence", "documentation", "website"]), url: "https://example.org/x",
    ...(chance(2) ? { comment: "Ebb lifecycle source" } : {}) }];
  if (depth < 2 && chance(8)) result.components = [component(depth + 1)];
  if (depth < 2 && chance(12)) result.pedigree = { [pick(["ancestors", "descendants", "variants"])]: [component(depth + 1)] };
  return result;
};
const some = (count, make) => Array.from({ length: random(count) + 1 }, make);
const cyclonedx = () => ({ bomFormat: "CycloneDX", specVersion: pick(["1.2", "1.3", "1.4", "1.5", "1.6", "1.6", "1.7"]), version: 1,
  ...(chance(4) ? { metadata: { component: component(1) } } : {}), components: some(5, () => component(0)) });
const spdx2 = () => ({ spdxVersion: "SPDX-2.3", SPDXID: "SPDXRef-DOCUMENT", name: "é", packages: some(4, () => {
  const { purl, version } = releases();
  return { SPDXID: "SPDXRef-a", name: "a", versionInfo: version,
    ...(chance(5) ? {} : { externalRefs: [chance(6)
      ? { referenceCategory: "SECURITY", referenceType: "cpe23Type", referenceLocator: "cpe:2.3:a:nodejs:node.js:18.0.0:*:*:*:*:*:*:*" }
      : { referenceCategory: "PACKAGE-MANAGER", referenceType: "purl", referenceLocator: purl }] }),
    ...(chance(6) ? { validUntilDate: "2030-01-01T00:00:00Z" } : {}),
    ...(chance(8) ? { annotations: [{ annotationType: "OTHER", annotator: "Person: x", annotationDate: "2020-01-01T00:00:00Z", comment: "keep" }] } : {}) };
}) });
const spdx3Package = (index) => {
  const { purl, version } = releases();
  return { type: "software_Package", spdxId: pick([`urn:x:${index}`, `urn:x:é ${index}`, "nocolon"]), name: "a",
    software_packageVersion: version,
    ...(chance(4) ? { externalIdentifier: [{ type: "ExternalIdentifier", externalIdentifierType: pick(["packageUrl", "cpe23"]), identifier: purl }] }
      : { software_packageUrl: purl }),
    ...(chance(6) ? { validUntilTime: "2030-01-01T00:00:00Z" } : {}) };
};
const context = () => pick(["https://spdx.org/rdf/3.0.1/spdx-context.jsonld", ["https://spdx.org/rdf/3.0.0/spdx-context.jsonld"]]);
const spdx3 = () => {
  if (chance(4)) return { "@context": context(), ...spdx3Package(0) };
  const packages = some(3, (_, index) => spdx3Package(index));
  const ids = packages.map((p) => p.spdxId);
  return { "@context": context(), "@graph": [
    { type: "SpdxDocument", spdxId: "urn:x:doc", element: chance(3) ? [{ spdxId: ids[0] }] : ids, rootElement: ids.slice(0, 1) },
    ...packages] };
};
const now = "2026-12-30T12:34:56.789Z";
const summaryOf = (result) => `${JSON.stringify(result.document, null, 2)}\n${JSON.stringify(result.summary)}`;
const enrich = (text, format, predictions) => {
  const args = [text, format, predictions];
  let output;
  record("enrich", args, (t, f, p) => {
    const result = sbom.enrichSbom(JSON.parse(t), f ?? undefined, new Date(now), { predictions: p });
    output = `${JSON.stringify(result.document, null, 2)}\n`;
    return summaryOf(result);
  });
  return output;
};
const fixtures = [...readdirSync("tests/fixtures/sbom").map((name) => read(`tests/fixtures/sbom/${name}`)),
  ...vectors("sbom").map((vector) => JSON.stringify(vector.document))];
const documents = [...fixtures, ...[cyclonedx, spdx2, spdx3].flatMap((make) =>
  Array.from({ length: 60 * scale }, () => JSON.stringify(make())))];
for (const text of documents) {
  // Predictions come from a table that data updates rewrite, so only a fuzz run asks for them.
  const predictions = fuzz && chance(2);
  const format = chance(12) ? pick(["cyclonedx", "spdx"]) : null;
  const first = enrich(text, format, predictions);
  record("read", [text, format], (t, f) => sbom.readSbom(t, f ? { format: f } : {}));
  if (chance(2)) record("checkSbom", [text], (t) => sbom.checkSbom(t));
  if (first !== undefined) {
    // Ebb's own output, enriched again, and again after an edit.
    enrich(first, null, predictions);
    if (chance(2)) enrich(JSON.stringify(mutate(JSON.parse(first))), null, predictions);
    if (chance(3)) record("read", [first, null], (t) => sbom.readSbom(t));
  }
  if (chance(2)) {
    const broken = JSON.stringify(mutate(JSON.parse(text)));
    enrich(broken, null, false);
    record("read", [broken, null], (t) => sbom.readSbom(t));
  }
  if (chance(8)) record("read", [garble(text), null], (t) => sbom.readSbom(t));
}
for (const text of ["<bom/>", "  SPDXVersion: SPDX-2.3", "[1]", "\ufeff {}", "  é"])
  record("read", [text, null], (t) => sbom.readSbom(t));

// CLE and OpenEoX.
const readOptions = () => ({ source: pick(["https://example.org/cle.json", "HTTPS://Example.ORG:443/a b/é", "http://x", "x", "https://u@x/"]),
  asOf: pick(["2020-01-01", "2026-12-30", "2030-01-01", "2026-02-30"]) });
const exported = () => {
  const rules = sample(subjects.filter((rule) => rule.deadline), 8);
  return cleExport.exportCle(rules.filter((rule) => rule.purl === rules[0].purl || chance(3))).documents;
};
const cleDocuments = Array.from({ length: 60 * scale }, () => exported()).flat();
for (const document of [...cleDocuments, ...json("tests/fixtures/cle/apache-maven.recording.json").pages?.map((p) => p.body) ?? []]) {
  const text = typeof document === "string" ? document : JSON.stringify(document);
  const extra = () => {
    const copy = JSON.parse(text);
    if (!copy.events) return copy;
    const top = (copy.events[0]?.id ?? 0) + 1;
    copy.events.unshift(pick([
      { id: top, type: "withdrawn", effective: now, published: now, eventId: random(top) + 1 },
      { id: top, type: "released", effective: now, published: now, version: "1.0.0" },
      { id: top, type: "componentRenamed", effective: now, published: now, identifiers: [{ type: "purl", value: "x" }], references: ["https://x", "https://x"] },
      { id: top, type: "endOfLife", effective: "2030-01-01T00:00:00Z", published: now, versions: [{ range: "vers:npm/*" }] },
    ]));
    return chance(2) ? copy : { ...copy, next: "https://example.org/2" };
  };
  for (const variant of [text, JSON.stringify(extra()), JSON.stringify(mutate(JSON.parse(text))),
    ...(chance(4) ? [garble(text)] : [])]) {
    record("cle", [variant, readOptions()], (t, o) => cle.readCle(t, o));
  }
}
const schema = "https://docs.oasis-open.org/openeox/eox-core/v1.0/schema/core.json";
const eox = () => {
  const rule = pick(subjects);
  const stamp = () => pick([`${rule.deadline ?? "2027-01-01"}T00:00:00Z`, "2030-05-05T01:02:03.5Z", "2020-01-01T00:00:00Z", "tba", true, false]);
  return { identifier: rule.purl, records: some(3, () => ({ vers: pick([rule.vers, "vers:npm/<2.0.0", "nope"]),
    core: { $schema: schema, end_of_life: stamp(), end_of_security_support: stamp(), last_updated: "2026-01-02T03:04:05Z" } })) };
};
for (let index = 0; index < 200 * scale; index++) {
  const document = eox();
  const text = pick([JSON.stringify(document), JSON.stringify(document), JSON.stringify(mutate(document)), garble(JSON.stringify(document))]);
  record("openeox", [text, readOptions()], (t, o) => openeox.readOpenEox(t, o));
}

// Exports.
for (let index = 0; index < 60 * scale; index++) {
  const first = pick(subjects);
  const rules = [first, ...subjects.filter((rule) => rule.purl === first.purl).slice(0, 6), ...sample(subjects, 6)];
  record("exportCle", [rules], cleExport.exportCle);
  const filters = {
    rules,
    asOf: pick([undefined, "2020-01-01", "2026-12-30"]),
    within: pick([undefined, "1y", "10y", 90, "x"]),
    ...(chance(3) ? { ecosystem: [first.ecosystem.toUpperCase()] } : {}),
    ...(chance(3) ? { purl: [first.purl, " "] } : {}),
    ...(chance(4) ? { stamp: pick(["2026-12-30", "2026-12-30T01:02:03+05:30", "2026-12-30T23:59:59.999Z", "nope"]) } : {}),
    ...(chance(4) ? { name: "Ébb; a, b\\c\nd".repeat(random(6)) } : {}),
    ...(chance(4) ? { baseUrl: pick(["https://example.org/api///", "https://EXAMPLE.org:443", "nope"]) } : {}),
  };
  record("ical", [filters], (o) => ical.toICal(o));
}
for (let index = 0; index < 100 * scale; index++) {
  const line = Array.from({ length: random(40) }, () => pick(["a", "é", "✓", "𝔘", "\\", ";", ",", "\n", "\r\n", " ", "abcdefgh"])).join("");
  record("fold", [line], (l) => `${ical.escapeICalText(l)}|${ical.foldICalLine(l)}`);
}

// Scanner reports.
const reports = ["trivy/fs-report", "trivy/image-report", "trivy/no-pkgs-report", "grype/image-report", "grype/image-syft",
  "syft/syft-v0", "syft/syft-v1"].map((name) => json(`tests/fixtures/${name}.json`));
const small = reports.map((report) => {
  const copy = structuredClone(report);
  for (const key of ["Results", "matches", "artifacts"]) if (copy[key]) copy[key] = copy[key].slice(0, 6);
  for (const key of ["files", "artifactRelationships"]) if (copy[key]) copy[key] = [];
  for (const result of copy.Results ?? []) for (const key of ["Packages", "Vulnerabilities"]) if (result[key]) result[key] = result[key].slice(0, 6);
  return copy;
});
for (const report of small) {
  for (let index = 0; index < 12 * scale; index++) {
    const document = index === 0 ? report : mutate(report);
    const items = document.Results?.[0]?.Packages ?? document.artifacts ?? [];
    const rule = pick(subjects);
    if (items[0] && typeof items[0] === "object" && chance(2))
      Object.assign(items[0], { purl: rule.purl, PURL: rule.purl, Version: "1.0.0", version: "1.0.0" });
    const text = chance(10) ? garble(JSON.stringify(document)) : JSON.stringify(document);
    const asOf = pick([undefined, "2026-12-30", "x"]);
    for (const [fn, reader] of [["trivy", trivy.readTrivyReport], ["grype", grype.readGrypeReport]]) {
      record(fn, [text, asOf ?? null], (t, d) => {
        const input = reader(t);
        const combined = merge.mergeBridgeReport(input, d === null ? undefined : { asOf: d });
        return `${JSON.stringify(input)}\n${JSON.stringify(combined)}\n${merge.formatBridgeMarkdown(combined)}`;
      });
    }
  }
}

// Commands that read files run in a directory of their own.
const work = mkdtempSync(join(tmpdir(), "ebb-e5-files-"));
const capture = async (files, args, run) => {
  const directory = join(work, "case");
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, name)), { recursive: true });
    writeFileSync(join(directory, name), text);
  }
  process.chdir(directory);
  let stdout = "";
  let stderr = "";
  try {
    const exit = await run(args, { stdout: { write: (t) => (stdout += t) }, stderr: { write: (t) => (stderr += t) } });
    // A lone surrogate inside the printed JSON is escaped, so `toWellFormed` would miss it.
    const printed = JSON.stringify([exit, stdout, stderr]).replace(/\\+ud[89a-f][0-9a-f]{2}/g, "\ufffd");
    return { ok: printed.replaceAll(process.cwd(), "$CWD") };
  } finally {
    process.chdir(repository);
  }
};
const command = async (fn, files, args, run) => cases.push({ fn, args: [files, args], ...(await capture(files, args, run)) });

const declarations = vectors("declaration").map((vector) => vector.declaration);
const toml = (value) => {
  const scalar = (v) => (v && typeof v === "object" && !Array.isArray(v)
    ? `{ ${Object.entries(v).map(([k, x]) => `${k} = ${scalar(x)}`).join(", ")} }` : JSON.stringify(v));
  const { lines, ...fields } = value ?? {};
  let text = `[project]\nname = "example-tool" # é\n[tool.lifecycle]\n`;
  for (const [key, v] of Object.entries(fields)) text += `${key} = ${scalar(v)}\n`;
  for (const line of Array.isArray(lines) ? lines : []) {
    text += "[[tool.lifecycle.lines]]\n";
    for (const [key, v] of Object.entries(line ?? {})) text += `${key} = ${scalar(v)}\n`;
  }
  return text;
};
const garbleToml = (text) => pick([text, garble(text), `${text}[[tool.lifecycle.lines]]\nversions = 'vers:semver/*'\n`,
  `[tool.other]\nx = """\n[tool.lifecycle]\n"""\n${text}`, `${text}[tool . lifecycle]\n`, text.replace("=", "")]);
for (const request of declarations) {
  for (let index = 0; index < 8 * scale; index++) {
    const document = index === 0 ? request.document : mutate(request.document);
    const format = pick(["text", "json", "github"]);
    const text = chance(8) ? garble(JSON.stringify(document, null, 2)) : JSON.stringify(document, null, 2);
    let files;
    let path = ".";
    if (request.format === "npm") {
      files = { "package.json": text };
      for (const [name, value] of Object.entries(request.files ?? {})) files[name] = JSON.stringify(value, null, 2);
    } else if (request.format === "pypi") {
      files = { "pyproject.toml": garbleToml(toml(document?.tool?.lifecycle)) };
    } else {
      const name = pick(["lifecycle.json", "other.json"]);
      files = { [name]: text };
      path = chance(2) && name === "lifecycle.json" ? "." : name;
    }
    if (chance(8)) files["lifecycle.json"] = JSON.stringify(request.root ?? mutate(request.document));
    await command("validate", files, [path, "--format", format], validate.runValidate);
  }
}
for (const args of [["--help"], ["a", "b"], ["--kind", "x"], ["--format", "x"], ["--nope"], ["-x"], ["--kind"], ["--format", "-a"],
  ["missing"], ["--kind", "document", "."], ["--format=json", "missing"]])
  await command("validate", {}, args, validate.runValidate);

// The document schemas: valid documents of every format and their mutations.
const formats = [...vectors("producer").map((v) => v.document), ...[vectors("compat")].flat().flatMap((v) => v.tables ?? []),
  json("registry/tables/image-variants.json"), json("examples/registry.v2.example.json"),
  ...["decision-diff", "gpu-compatibility", "javascript-compatibility", "evidence-resolution", "python-compatibility",
    "database-driver-compatibility", "support-context", "kubernetes-compatibility", "lifecycle-consequences"]
    .flatMap((name) => {
      try {
        return ["expected", "positive"].flatMap((file) => {
          const found = [];
          const walk = (v) => {
            if (!v || typeof v !== "object") return;
            if (typeof v.schemaVersion === "string" && v.schemaVersion.startsWith("ebb.")) found.push(v);
            else Object.values(v).forEach(walk);
          };
          walk(json(`tests/conformance/${name}/${file}.json`));
          return found.slice(0, 3);
        });
      } catch {
        return [];
      }
    })].filter((document) => JSON.stringify(document).length < 20000);
for (const document of formats) {
  for (let index = 0; index < 12 * scale; index++) {
    const variant = index === 0 ? document : mutate(document);
    if (index > 0 && chance(2) && variant && typeof variant === "object") variant.schemaVersion = document.schemaVersion;
    const text = JSON.stringify(variant);
    try {
      cases.push({ fn: "producer", args: [text, "2026-12-30"], ok: JSON.stringify(await producer.checkProducer(JSON.parse(text), "2026-12-30")) });
    } catch (error) {
      cases.push({ fn: "producer", args: [text, "2026-12-30"], ...(error instanceof TypeError ? { crash: error.message } : { error: error.message }) });
    }
  }
}
for (const args of [[], ["--help"], ["producer"], ["consumer"], ["consumer", "--"], ["producer", "missing"],
  ["consumer", "--nope", "--", "x"]])
  await command("conformance", {}, args, conformance.runConformance);

// Rule lint.
const registry = (rules, ecosystem = rules[0]?.ecosystem ?? "npm") =>
  JSON.stringify({ schemaVersion: "ebb.registry.v2", ecosystem, rules }, null, 2);
for (let index = 0; index < 40 * scale; index++) {
  const rule = pick(subjects);
  const rules = [rule, ...subjects.filter((r) => r.ecosystem === rule.ecosystem).slice(0, 3)];
  const replaced = { ...structuredClone(rule), id: `${rule.id}.copy`, replacements: [{ purl: rules[1]?.purl ?? rule.purl, name: "x", kind: "successor" }] };
  const texts = [registry([...rules, replaced]), registry(rules.map((r) => (chance(2) ? mutate(r) : r)), rule.ecosystem)];
  const files = { "registry/a.json": texts[0], "registry/B.json": chance(4) ? garble(texts[1]) : texts[1], "registry/aliases.json": "{}" };
  await command("lint", files, [], async (_, io) => {
    const result = await lint.lintRuleFiles(await lint.defaultRuleFiles(process.cwd()));
    io.stdout.write(`${JSON.stringify(result)}\n${lint.renderRuleLintText(result)}`);
    return 0;
  });
}
rmSync(work, { recursive: true, force: true });

// The committed file keeps a long answer as its digest, and a case once.
const line = ({ fn, args, ok, error, crash }) => {
  const long = !fuzz && ok?.length > 300;
  const result = long ? { sha256: createHash("sha256").update(ok).digest("hex") }
    : { ok: ok?.toWellFormed(), error: error?.toWellFormed(), crash };
  // A lone surrogate (V8 cuts its messages by UTF-16 units) becomes U+FFFD, as Rust writes it.
  return `${JSON.stringify({ fn, args, ...result }, (_, v) => (typeof v === "string" ? v.toWellFormed() : v))}\n`;
};
const lines = new Set(cases.map(line));
if (!fuzz) {
  // Keep the committed file small: at most this many cases of each function, spread over the run.
  const byFunction = Map.groupBy([...lines].slice(1), (text) => text.slice(0, text.indexOf(",")));
  const kept = new Set([...byFunction.values()].flatMap((list) => {
    const step = Math.max(1, Math.ceil(list.length / 110));
    return list.filter((_, index) => index % step === 0);
  }));
  for (const text of [...lines].slice(1)) if (!kept.has(text)) lines.delete(text);
}
writeFileSync(out, [...lines].join(""));
console.log(`${lines.size} cases in ${out}`);
process.exit(0);
