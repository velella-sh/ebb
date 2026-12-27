/** Post-release acceptance: run the 0.3.2 scenarios against the exact package published on npm. */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildCohortFromRules, readBaseline, runCohort } from "../coverage/unknown-line.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const [prefix, out] = process.argv.slice(2);
if (!prefix || !out) throw new Error("Usage: accept-published.js <npm ci prefix> <directory>");

// The prefix is installed from a lockfile, so npm has already verified the package against this integrity.
const lock = JSON.parse(readFileSync(join(prefix, "package-lock.json"), "utf8")) as {
  packages: Record<string, { version: string; integrity: string }>;
};
const { version, integrity } = lock.packages["node_modules/@velella/ebb"]!;
const work = mkdtempSync(join(tmpdir(), "ebb-accept-"));
const run = (command: string, args: string[], input?: string) =>
  execFileSync(command, args, { cwd: work, encoding: "utf8", input, maxBuffer: 64 * 1024 * 1024 });

const root = resolve(prefix, "node_modules/@velella/ebb");
const load = (file: string) => import(pathToFileURL(join(root, "dist/src", file)).href);
const api = (await load("index.js")) as typeof import("../../src/index.js");
const { loadDataFile } = (await load("data-source.js")) as typeof import("../../src/data-source.js");
const { validateRegistryV2, isComponentRule } = (await load("registry.js")) as typeof import("../../src/registry.js");
await api.preload();
const ebb = (...args: string[]) => run(process.execPath, [join(root, "dist/src/bin.js"), ...args]);

const rules: RegistryV2Rule[] = [];
for (const file of readdirSync(join(root, "registry"))) {
  if (!file.endsWith(".json") || file === "aliases.json" || file === "github-actions-shas.json") continue;
  rules.push(...validateRegistryV2(await loadDataFile(`registry/${file}`)).rules);
}
const dataStatus = JSON.parse(ebb("data-status", "--json")) as Record<string, unknown>;
const status = (purl: string, v?: string) => api.check(purl, v).status;

// accept-lines: versions before the oldest finished line are not `ok`.
const old = (
  [
    ["pkg:gem/rails", "3.0.0"],
    ["pkg:npm/electron", "1.0.0"],
    ["pkg:npm/react-native", "0.40.0"],
    ["pkg:nuget/Microsoft.EntityFrameworkCore", "1.0.0"],
  ] as const
).map(([purl, v]) => ({ purl, version: v, status: status(purl, v) }));
const cohort = buildCohortFromRules(rules);
const current = runCohort(cohort.entries, api.check, cohort.skipped.length);
const earlier = (readBaseline() as unknown as { items: { purl: string; version: string }[] }).items;
const baseline = runCohort(earlier, api.check);
const lines = {
  old,
  cohort: current,
  baselineCohort: baseline,
  failures: [
    ...old.filter((row) => row.status === "ok").map((row) => row.purl),
    ...(current.ok || baseline.ok ? ["cohort still answers ok"] : []),
  ],
};

// accept-abandoned: the same signal on every surface, and no status from it.
const purl = "pkg:golang/github.com/golang/dep@v0.5.4";
const api0 = api.check(purl);
const json = JSON.parse(ebb("check", purl, "--json")) as typeof api0;
const text = ebb("check", purl);
const rpc = [
  {
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "accept", version: "1" } },
  },
  { method: "notifications/initialized" },
  { id: 2, method: "tools/call", params: { name: "check", arguments: { purl } } },
];
const replies = run(
  process.execPath,
  [join(root, "dist/src/bin.js"), "mcp"],
  rpc.map((message) => JSON.stringify({ jsonrpc: "2.0", ...message })).join("\n") + "\n",
)
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line) as { id?: number; result?: { structuredContent: typeof api0 } });
const mcp = replies.find((reply) => reply.id === 2)!.result!.structuredContent;
const bom = {
  bomFormat: "CycloneDX",
  specVersion: "1.6",
  version: 1,
  components: [{ type: "library", name: "dep", purl }],
};
writeFileSync(join(work, "bom.json"), JSON.stringify(bom));
const enriched = JSON.parse(ebb("sbom", "enrich", "bom.json")) as {
  components: { properties?: { value: string }[] }[];
};
const sbom = (enriched.components[0]!.properties ?? []).map(({ value }) => JSON.parse(value) as unknown);
const signal = JSON.stringify(api0.unmaintainedEvidence);
const abandoned = {
  purl,
  status: api0.status,
  signal: api0.unmaintainedEvidence,
  text: text.split("\n").filter((line) => line.includes("Maintenance signal:")),
  failures: [
    ...(signal ? [] : ["no signal"]),
    ...(api0.status === "no-data" && !api0.matches.length ? [] : [`status changed to ${api0.status}`]),
    ...(JSON.stringify(json.unmaintainedEvidence) === signal && json.status === api0.status ? [] : ["JSON differs"]),
    ...(JSON.stringify(mcp.unmaintainedEvidence) === signal && mcp.status === api0.status ? [] : ["MCP differs"]),
    ...(JSON.stringify(sbom) === signal ? [] : ["SBOM differs"]),
    ...(/Maintenance signal:/u.test(text) ? [] : ["CLI text has no signal"]),
  ],
};

// accept-apis: each removal of a target runtime, library or Action is answered with its replacement.
const targets: [string, (rule: RegistryV2Rule) => boolean][] = [
  ["nodejs", (rule) => rule.purl === "pkg:github/nodejs/node"],
  ["python", (rule) => rule.purl === "pkg:github/python/cpython"],
  ["java", (rule) => rule.purl === "pkg:generic/java"],
  ["react", (rule) => rule.purl === "pkg:npm/react"],
  ["react-dom", (rule) => rule.purl === "pkg:npm/react-dom"],
  ["django", (rule) => rule.purl === "pkg:pypi/django"],
  ["pandas", (rule) => rule.purl === "pkg:pypi/pandas"],
  ["github-actions", (rule) => rule.ecosystem === "github-actions"],
];
const apiFailures: string[] = [];
const removals = targets.map(([target, match]) => {
  const found = rules.filter((rule) => rule.event === "removed" && match(rule));
  if (!found.length) apiFailures.push(`${target}: no removal rules`);
  let replaced = 0;
  for (const rule of found) {
    // The first concrete version named by the range.
    const first = /[/|](?:>=|=)?([0-9][^|]*)/u.exec(rule.vers)?.[1] ?? "1";
    // Source and symbol rules describe an API inside a runtime: rulesFor() returns them and check() leaves them out.
    const matched = api.check(rule.purl, first).matches.some((m) => m.ruleId === rule.id);
    const answered = isComponentRule(rule)
      ? matched
      : !matched && api.rulesFor(rule.purl).some((r) => r.id === rule.id);
    if (!answered) apiFailures.push(`${rule.id}: not answered at ${first}`);
    if (rule.replacement || rule.replacements?.length) replaced++;
    else if (!rule.noSuccessor) apiFailures.push(`${rule.id}: no replacement and no noSuccessor`);
  }
  return { target, rules: found.length, withReplacement: replaced, withoutSuccessor: found.length - replaced };
});
const apis = { removals, failures: apiFailures };

const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: id } = process.env;
const tag = execFileSync("git", ["ls-remote", "origin", `refs/tags/v${version}^{}`], { encoding: "utf8" });
const header = {
  schemaVersion: "ebb.metrics.v1",
  measuredAt: new Date().toISOString(),
  commit: tag.split("\t")[0] || null,
  run: id ? `${server}/${repository}/actions/runs/${id}` : null,
  version,
  packageDigest: { integrity },
  dataVersion: dataStatus.dataVersion ?? dataStatus.version ?? null,
};
mkdirSync(out, { recursive: true });
let failed = false;
for (const [name, result] of Object.entries({ lines, abandoned, apis })) {
  const record = { ...header, ...result, result: result.failures.length ? "fail" : "pass" };
  writeFileSync(join(out, `${name}-${version}.json`), `${JSON.stringify(record, null, 2)}\n`);
  console.log(name, record.result, result.failures.slice(0, 20));
  failed ||= result.failures.length > 0;
}
if (failed) process.exitCode = 1;
