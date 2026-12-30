// Records what the TypeScript modules of E11a answer while their own tests run, for
// crates/ebb-tools/tests/e11a.rs. Run `npm run build` first; dist/ is restored afterwards.
//
//   node rust/record-e11a.mjs
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const out = "crates/ebb-tools/tests/fixtures/e11a.json";
const log = join(tmpdir(), `e11a-${process.pid}.jsonl`);

const modules = {
  "metrics/header": "metric metricItems",
  "sources/archive-reference": "captureDay replayTimestamp validCaptureTimestamp matchesCaptureSource hasArchiveReference",
  "sources/source-date": "containsDate evidenceDates",
  "sources/source-independence": "officialDocument evidenceCoverage singleSourceReason renderSourceCoverage",
  "sources/check-sources":
    "checkSources isBotChallenge evaluateJsonPointer extractRuleVersionTokens updatedLock failingCategories renderSummary normalizeGitHubBlobUrl formatDeadSourceMarker extractDeadSourceHash renderDeadSourceIssue",
  "vendor-drift/content": "pageText contentFingerprint",
  "vendor-drift/extract": "tableLabels locate extract",
  "vendor-drift/locator": "dateLocators validateLocators datedCoverage",
  "build/registry-shards": "assemble",
  "rules/lifecycle-declaration": "declarationRule declarationAnswer",
  "rules/rule-cases": "matchingRules renderCaseFailure",
  "docs/markdown": "escapeTableCell slugifyHeading extractHeadings categorizeUrl extractMarkdownLinks",
  "release/data-changelog": "ruleLink linkRuleIdsInMarkdown formatChangelogSection generateAtomFeed prependChangelogEntry",
  "release/prepare": "nextRelease bumpManifests releaseNotes",
  "safety/anomaly": "hasContent sourceHash changeSignatures detectAnomalies quarantine",
  "safety/budget": "cleanBatch limitFor budget",
  "rule-checks/gates": "requiredGates",
  "coverage/runtimes":
    "deadlineMatchesOfficial assessRuntime formatCoverageText formatCoverageTable formatCoverageIssueBody coverageIssueTitle coverageIssueMarker",
  "importers/diff": "fingerprint overlayDraft componentRangeKey supportContextClaimSignature diffDrafts hasChanges renderDiffText",
  "importers/html": "decodeEntities stripHtml",
  "importers/registry-text": "publisher noDeadline noSuccessor deprecatedTitle nugetSummary packagistSummary",
  "importers/vendor-lines": "vendorLineRule vendorPhasePair",
};

// Loaded by every wrapper: serializes one call and appends it to the log.
const recorder = `
import { appendFileSync } from "node:fs";
class Opaque extends Error {}
function plain(value) {
  if (typeof value === "function") throw new Opaque();
  if (value === null || typeof value !== "object") return Number.isNaN(value) ? { $nan: true } : value;
  if (value instanceof Date) return { $date: value.toISOString() };
  if (value instanceof URL) return { $url: value.href };
  if (value instanceof Set) return { $set: [...value].map(plain) };
  if (value instanceof Map) return { $map: [...value].map(([k, v]) => [k, plain(v)]) };
  if (ArrayBuffer.isView(value)) throw new Opaque();
  if (Array.isArray(value)) return value.map((item) => (item === undefined ? null : plain(item)));
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => [k, plain(v)]));
}
export function write(f, a, outcome) {
  try {
    const line = JSON.stringify({ f, a: plain(a), ...("e" in outcome ? outcome : { r: plain(outcome.r ?? null) }) });
    if (line.length < 6000) appendFileSync(process.env.E11A_LOG, line + "\\n");
  } catch (error) {
    if (!(error instanceof Opaque)) throw error;
  }
}
export function wrap(name, fn) {
  return function (...args) {
    let before;
    try {
      // Arguments as they were: several functions write into what they are given.
      before = name === "rules/lifecycle-declaration.declarationAnswer" ? structuredClone(args.slice(0, 1)) : structuredClone(args);
      if (args.some((x) => x instanceof URL)) before = args;
    } catch {
      before = args;
    }
    const done = (r) => (write(name, before, { r }), r);
    const failed = (error) => {
      write(name, before, { e: error.message });
      throw error;
    };
    try {
      const result = fn.apply(this, args);
      return result instanceof Promise ? result.then(done, failed) : done(result);
    } catch (error) {
      failed(error);
    }
  };
}
export function wrapCheckSources(fn) {
  return async (input) => {
    const seen = {};
    const observe = async (url) => (seen[url] = await input.observe(url));
    const result = await fn({ ...input, observe });
    write("sources/check-sources.checkSources", [input.registries, input.lock, input.now, seen], { r: result.report });
    return result;
  };
}
`;

const wrapped = [];
writeFileSync("dist/tools/e11a-recorder.js", recorder);
try {
  for (const [module, names] of Object.entries(modules)) {
    const path = `dist/tools/${module}.js`;
    const original = path.replace(/\.js$/, ".orig.js");
    renameSync(path, original);
    wrapped.push([path, original]);
    const exports = names.split(" ").map((name) =>
      name === "checkSources"
        ? "export const checkSources = wrapCheckSources(m.checkSources);"
        : `export const ${name} = wrap("${module}.${name}", m.${name});`,
    );
    writeFileSync(
      path,
      [
        `export * from "./${basename(original)}";`,
        `import * as m from "./${basename(original)}";`,
        `import { wrap, wrapCheckSources } from "../e11a-recorder.js";`,
        ...exports,
      ].join("\n"),
    );
  }

  const imports = new RegExp(`tools/(${Object.keys(modules).join("|")})\\.js`);
  const tests = readdirSync("dist/tests", { recursive: true })
    .filter((file) => file.endsWith(".test.js"))
    .map((file) => join("dist/tests", file))
    .filter((file) => imports.test(readFileSync(file, "utf8")));
  writeFileSync(log, "");
  spawnSync(process.execPath, ["--test", ...tests], {
    env: { ...process.env, E11A_LOG: log },
    stdio: "ignore",
  });

  // Inputs the tests leave out.
  const extra = `
    const load = (m) => import("./tools/" + m + ".js");
    const header = await load("metrics/header");
    for (const value of [[1], { date: "2026-01-02x", revision: "${"a".repeat(40)}" }, { at: 5, items: [] }]) header.metric(value);
    for (const text of ["[1,2]", '{"items":[3]}', "{}", "nope"]) try { header.metricItems(text); } catch {}
    const dates = await load("sources/source-date");
    for (const text of ["2026-04-30-12", "2026-04-30.1", "2026-04-3", "Sept. 3rd, 2027", "31 of March 2026", "1/2/2026", "30-Feb-2026", "2026", "May 2027", "2026-04x", "a2026-04-30"]) {
      dates.evidenceDates(text);
      dates.containsDate(text, "2026-04-30");
    }
    dates.containsDate("<td>30 <b>April</b>\\u00a02026</td>", "2026-04-30");
    const html = await load("importers/html");
    for (const text of ["a < b &amp;lt; &#x41;&#65;&bogus;&#1114112;", "<!-- x --><p a='>'>t</p><script>1</scr</script >u<br/>", "<a <b>c"]) {
      html.stripHtml(text);
      html.decodeEntities(text);
    }
    const content = await load("vendor-drift/content");
    content.pageText("<style>a</style><p>x&nbsp;&ndash;&#x26;</p><!--c-->");
    content.contentFingerprint("<div-x data-generated-at>1</div>kept<span data-rendered-at='1'>n</span > page generated at 2026-01-01T00:00:00Z");
    const text = await load("importers/registry-text");
    for (const name of ["npm", "NuGet", "Packagist"]) text.publisher(name);
    text.noDeadline("https://a.example", new Date("2026-05-06T23:00:00Z"));
    text.noSuccessor("https://a.example");
    text.deprecatedTitle("a"); text.deprecatedTitle("a", "1–3"); text.deprecatedTitle("a", "2");
    text.nugetSummary("a", 1, "Legacy"); text.nugetSummary("a", 2, "Legacy, Other", "use b");
    text.packagistSummary("a", undefined, false); text.packagistSummary("a", "b", true); text.packagistSummary("a", "b c", false);
    const lines = await load("importers/vendor-lines");
    const source = { title: "Vendor", url: "https://a.example", accessedAt: "2026-01-01" };
    lines.vendorLineRule("nodejs", "pkg:generic/n", "n.1", "N", "18", "2027-01-01", "2026-01-01", source);
    lines.vendorLineRule("database", "pkg:generic/d", "d.1", "D", "8.4", "2025-01-01", "2026-01-01", source, "end-of-support");
    lines.vendorLineRule("x", "pkg:generic/d", "d.2", "D", "1.2.3.4", "2027-01-01", "2026-01-01", source, "end-of-active-support");
    for (const purl of ["pkg:gem/rails", "pkg:generic/debian", "pkg:generic/aws-rds/postgres", "pkg:npm/a"]) {
      const rule = (event, deadline) => ({ purl, vers: "v", event, deadline });
      for (const a of ["end-of-active-support", "scheduled-end-of-life"])
        for (const [b, day] of [["end-of-extended-support", "2028-01-01"], ["end-of-life", "2027-01-01"]])
          lines.vendorPhasePair(rule(a, "2027-01-01"), rule(b, day));
    }
    const independence = await load("sources/source-independence");
    for (const url of ["https://www.npmjs.com/package/@a/b/v/1", "https://registry.npmjs.org/%E0%A4%A", "https://repo.packagist.org/p2/A/b~dev.json", "https://pypi.org/simple/A_b.c/", "https://github.com/a/b/blob/main/c.md?x#y", "https://go.dev/ref/mod", "https://endoflife.date/x", "http://a.example", "https://u@a.example", "https://A.example:443/x/"]) independence.officialDocument(url);
    const extract = await load("vendor-drift/extract");
    extract.tableLabels("<table><tr><th>v<th>end</tr><tr><td>1</td><td>x</tr><tr><td>1</td></tr><tr><td colspan=2>2</td></tr></table>", "V", "End");
    const locator = await load("vendor-drift/locator");
    locator.dateLocators({ "https://a.example": [{ kind: "json-pointer", pointer: "/{line}", targets: [], claimOnly: true }], "https://b.example": [{ kind: "json-pointer", pointer: "/{line}", targets: [] }] });
    const changelog = await load("release/data-changelog");
    changelog.linkRuleIdsInMarkdown("- **Added** \x60a.b\x60 x\\n- **Renamed** \x60a\x60 \\u2192 \x60b c\x60\\n- **Renamed** \x60a\x60 \\u2192 \x60b\x60\\n- **Changed** \x60a\x60(x)");
  `;
  writeFileSync("dist/e11a-extra.mjs", extra);
  const run = spawnSync(process.execPath, ["dist/e11a-extra.mjs"], { env: { ...process.env, E11A_LOG: log }, stdio: "inherit" });
  if (run.status !== 0) throw new Error("the extra inputs failed");
} finally {
  for (const [path, original] of wrapped) if (existsSync(original)) renameSync(original, path);
  rmSync("dist/e11a-recorder.js", { force: true });
  rmSync("dist/e11a-extra.mjs", { force: true });
}

// The first distinct calls of each function, so the fixture stays readable.
const kept = new Map();
for (const line of readFileSync(log, "utf8").split("\n").filter(Boolean)) {
  // Recorded pages carry maintainers' addresses; the fixture does not need them.
  if (/[\w.+-]+@(gmail|outlook|hotmail|yahoo|proton)\.[a-z]+/.test(line)) continue;
  const name = JSON.parse(line).f;
  const calls = kept.get(name) ?? new Set();
  if (calls.size < 30) calls.add(line);
  kept.set(name, calls);
}
const lines = [...kept.keys()].sort().flatMap((name) => [...kept.get(name)].sort());
writeFileSync(out, `[\n${lines.join(",\n")}\n]\n`);
rmSync(log);
console.log(`${lines.length} calls of ${kept.size} functions -> ${out}`);
const all = Object.entries(modules).flatMap(([m, names]) => names.split(" ").map((n) => `${m}.${n}`));
console.log("never called:", all.filter((name) => !kept.has(name)).join(" ") || "none");
