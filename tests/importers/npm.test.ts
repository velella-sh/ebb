import assert from "node:assert/strict";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { test } from "node:test";
import { type RegistryV2 } from "../../src/registry.js";
import { diffDrafts } from "../../tools/importers/diff.js";
import { NPM_CANDIDATES } from "../../tools/importers/npm-candidates.js";
import {
  NPM_NAME,
  npmDeprecatedImporter,
  registryUrl,
  ruleSlug,
  packageMetadataUrl,
} from "../../tools/importers/npm.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import { withoutAccessDates } from "./evidence.js";
import { ImporterError, type ImporterContext } from "../../tools/importers/types.js";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { deprecatedMajorRanges, npmSelectionImporter } from "../../tools/importers/npm-versions.js";
import { validateSelection } from "../../tools/importers/selection/npm-top.js";
import { npmDeprecationCoverage } from "../../tools/coverage/npm-deprecated.js";

const recording = resolve("tests/importers/recordings/npm-deprecated.json");

function registry(responses: Record<string, unknown>): ImporterContext {
  return {
    now: new Date("2026-10-15T12:00:00Z"),
    async fetchText(url) {
      const response =
        responses[url] ??
        (!url.endsWith("/latest") && responses[`${url}/latest`] && !(responses[`${url}/latest`] instanceof Error)
          ? { versions: { "1.0.0": responses[`${url}/latest`] } }
          : undefined);
      if (response === undefined) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      if (response instanceof Error) throw response;
      return JSON.stringify(response);
    },
  };
}

test("drafts a deprecated rule for every candidate whose latest version carries a notice, from the recording", async () => {
  const drafts = await execute(npmDeprecatedImporter, { replay: recording });
  assert.equal(drafts.rules.length, NPM_CANDIDATES.length);
  const request = drafts.rules.find((rule) => rule.id === "npm.package.request.deprecated")!;
  assert.equal(request.purl, "pkg:npm/request");
  assert.ok(request.vers.startsWith("vers:npm/"));
  assert.ok(!request.vers.includes("*"));
  assert.equal(request.event, "deprecated");
  assert.equal(request.title, "request is deprecated");
  assert.equal(
    request.summary,
    'npm marks request as deprecated: "request has been deprecated, see https://github.com/request/request/issues/3142"',
  );
  assert.deepEqual(request["x-npm"], { package: "request" });
  assert.deepEqual(withoutAccessDates(request.sources), [
    { title: "request on npm", url: "https://www.npmjs.com/package/request" },
    { title: "request registry metadata", url: "https://registry.npmjs.org/request" },
  ]);
  assert.equal(request.deadline, undefined, "npm records no deprecation date");
  assert.deepEqual(drafts.notes, []);
});

test("scoped packages get a scoped PURL, an encoded registry URL, and a dotted rule id", async () => {
  const drafts = await execute(npmDeprecatedImporter, { replay: recording });
  const joi = drafts.rules.find((rule) => rule["x-npm"]?.package === "@hapi/joi")!;
  assert.equal(joi.id, "npm.package.hapi.joi.deprecated");
  assert.equal(joi.purl, "pkg:npm/%40hapi/joi");
  assert.equal(joi.sources[1]!.url, "https://registry.npmjs.org/@hapi%2fjoi");
  assert.equal(registryUrl("@hapi/joi"), "https://registry.npmjs.org/@hapi%2fjoi/latest");
});

test("every candidate is a valid, unique, sorted npm name whose rule id is unique", () => {
  assert.equal(new Set(NPM_CANDIDATES).size, NPM_CANDIDATES.length);
  assert.deepEqual([...NPM_CANDIDATES], [...NPM_CANDIDATES].sort());
  for (const name of NPM_CANDIDATES) assert.match(name, NPM_NAME, name);
  assert.equal(new Set(NPM_CANDIDATES.map(ruleSlug)).size, NPM_CANDIDATES.length);
});

test("builds rule ids from package names", () => {
  assert.equal(ruleSlug("request"), "request");
  assert.equal(ruleSlug("@hapi/joi"), "hapi.joi");
  assert.equal(ruleSlug("popper.js"), "popper.js");
  assert.equal(ruleSlug("JSONStream"), "jsonstream");
  assert.equal(ruleSlug("some_odd~name"), "some-odd-name");
});

test("rejects names npm does not allow", () => {
  for (const name of ["", "has space", "@scope", "@/name", "a/b", "UPPER space"])
    assert.doesNotMatch(name, NPM_NAME, name);
});

test("a registry URL percent-encodes every path metacharacter, including backslashes", () => {
  assert.equal(registryUrl("request"), "https://registry.npmjs.org/request/latest");
  assert.equal(registryUrl("@scope/name"), "https://registry.npmjs.org/@scope%2fname/latest");
  assert.equal(registryUrl("a\\b"), "https://registry.npmjs.org/a%5Cb/latest");
  assert.equal(registryUrl("a/b/c"), "https://registry.npmjs.org/a%2fb%2fc/latest");
  assert.equal(registryUrl("a?x=1#frag"), "https://registry.npmjs.org/a%3Fx%3D1%23frag/latest");
});

test("a package whose latest version is not deprecated produces no rule and is listed in the notes", async () => {
  const names = Object.fromEntries(NPM_CANDIDATES.map((name) => [registryUrl(name), { name, version: "1.0.0" }]));
  const result = await runImporter(
    npmDeprecatedImporter,
    registry({
      ...names,
      [registryUrl("request")]: { name: "request", version: "3.0.0", deprecated: "gone" },
      [registryUrl("tslint")]: { name: "tslint", deprecated: "" },
    }),
  );
  assert.deepEqual(
    result.rules.map((rule) => rule.id),
    ["npm.package.request.deprecated"],
  );
  assert.equal(result.notes.length, 1);
  const note = result.notes[0]!;
  assert.match(note, /^Not deprecated at their latest version, so no rule .*: .+\.$/);
  for (const name of ["@hapi/joi", "babel-eslint", "uglify-es"]) assert.ok(note.includes(name), name);
  assert.ok(note.includes("tslint"), "an empty notice is not a deprecation");
});

test("a package that was removed from npm is noted, but any other failure stops the run", async () => {
  const everything = Object.fromEntries(NPM_CANDIDATES.map((name) => [registryUrl(name), { name, deprecated: "old" }]));
  const missing = { ...everything };
  delete (missing as Record<string, unknown>)[registryUrl("sntp")];
  const result = await runImporter(npmDeprecatedImporter, registry(missing));
  assert.ok(result.notes.includes("Skipped sntp: not found on npm."));
  assert.equal(result.rules.length, NPM_CANDIDATES.length - 1);

  const outage = {
    ...everything,
    [registryUrl("sntp")]: new ImporterError(`GET ${registryUrl("sntp")} failed: HTTP 503`),
  };
  await assert.rejects(runImporter(npmDeprecatedImporter, registry(outage)), /HTTP 503/);
});

test("quotes long notices briefly and flattens whitespace", async () => {
  const everything = Object.fromEntries(NPM_CANDIDATES.map((name) => [registryUrl(name), { name }]));
  const long = `${"Please\n  move   to the replacement. ".repeat(20)}`;
  const result = await runImporter(
    npmDeprecatedImporter,
    registry({ ...everything, [registryUrl("request")]: { name: "request", deprecated: long } }),
  );
  const summary = result.rules[0]!.summary;
  assert.ok(summary.length <= 'npm marks request as deprecated: ""'.length + 280, `${summary.length}`);
  assert.ok(summary.endsWith('…"'));
  assert.doesNotMatch(summary, /\n|  /);
});

test("against the registry it updates the rules that exist and flags the one it would duplicate", async () => {
  const existing = JSON.parse(await readFile(resolve("registry/npm.json"), "utf8")) as RegistryV2;
  const drafts = await execute(npmDeprecatedImporter, { replay: recording });
  const diff = diffDrafts(drafts, existing);
  const existingIds = new Set(existing.rules.map((rule) => rule.id));
  const overlap = drafts.rules
    .map((rule) => rule.id)
    .filter((id) => existingIds.has(id))
    .sort();
  // Every drafted rule the registry already has is either updated (hand-written wording differs) or unchanged
  // (reviewed rules accepted straight from a draft).
  assert.deepEqual([...diff.changed.map((change) => change.id), ...diff.unchanged].sort(), overlap);
  for (const id of [
    "npm.package.babel-eslint.deprecated",
    "npm.package.tslint.deprecated",
    "npm.package.uglify-es.deprecated",
  ]) {
    assert.ok(overlap.includes(id), `${id} is reviewed against its version-specific draft`);
  }
  assert.deepEqual(diff.duplicates, [], "version-specific drafts do not duplicate a wildcard lifecycle rule");
  assert.equal(diff.added.length, drafts.rules.length - overlap.length);
});

test("a response that is not JSON is reported with its URL", async () => {
  await assert.rejects(
    runImporter(npmDeprecatedImporter, { now: new Date("2026-10-15T12:00:00Z"), fetchText: async () => "<html>" }),
    /not valid JSON/,
  );
});

test("a latest-version notice never marks older unflagged releases deprecated", async () => {
  const result = await runImporter(npmDeprecatedImporter, {
    now: new Date("2026-10-19T12:00:00Z"),
    async fetchText(url) {
      if (url === registryUrl("@types/glob"))
        return JSON.stringify({ name: "@types/glob", version: "9.0.0", deprecated: "stub" });
      if (url === registryUrl("@types/glob").replace(/\/latest$/, ""))
        return JSON.stringify({
          versions: {
            "8.1.0": { version: "8.1.0" },
            "9.0.0": { version: "9.0.0", deprecated: "stub" },
          },
        });
      throw new ImporterError(`GET ${url} failed: HTTP 404`);
    },
  });
  assert.equal(result.rules[0]?.vers, "vers:npm/9.0.0");
});

test("npmDeprecatedImporter filters non-strict semver keys and sorts deprecated versions canonically", async () => {
  const result = await runImporter(npmDeprecatedImporter, {
    now: new Date("2026-10-19T12:00:00Z"),
    async fetchText(url) {
      if (url === registryUrl("request"))
        return JSON.stringify({ name: "request", version: "2.88.2", deprecated: "legacy" });
      if (url === registryUrl("request").replace(/\/latest$/, ""))
        return JSON.stringify({
          versions: {
            "1.10.0": { version: "1.10.0", deprecated: "old" },
            "01.2.3": { version: "01.2.3", deprecated: "loose-only" },
            latest: { version: "latest", deprecated: "non-semver" },
            "1.2.0": { version: "1.2.0", deprecated: "old" },
            "1.0.0-alpha.1": { version: "1.0.0-alpha.1", deprecated: "pre" },
            "1.0.0-2": { version: "1.0.0-2", deprecated: "pre" },
            "1.0.0": { version: "1.0.0", deprecated: "old" },
          },
        });
      throw new ImporterError(`GET ${url} failed: HTTP 404`);
    },
  });
  assert.equal(result.rules[0]?.vers, "vers:npm/1.0.0-2|1.0.0-alpha.1|1.0.0|1.2.0|1.10.0");
});

const exec = promisify(execFile);
const preload = pathToFileURL(resolve("dist/tests/importers/fake-npm-preload.js")).href;

async function cli(script: string, args: string[], env: Record<string, string> = {}) {
  try {
    const result = await exec(process.execPath, ["--import", preload, script, ...args], {
      env: { ...process.env, ...env },
      maxBuffer: 64 * 1024 * 1024,
    });
    return { ...result, code: 0 };
  } catch (error) {
    const { stdout, stderr, code } = error as { stdout: string; stderr: string; code: number };
    return { stdout, stderr, code };
  }
}

const TOP = "dist/tools/importers/selection/npm-top.js";
const VERSIONS = "dist/tools/importers/npm-versions.js";

test("deprecatedMajorRanges excludes only prereleases inside the deprecated lines", () => {
  const [range] = deprecatedMajorRanges({
    versions: {
      "0.9.0-beta.1": {},
      "0.9.0": { deprecated: "old" },
      "1.0.0-rc.1": {},
      "1.0.0": { deprecated: "old" },
      "3.0.0-rc.1": {},
    },
  });
  assert.equal(range?.vers, "vers:npm/>=0.9.0|!=1.0.0-rc.1|<=1.0.0");
});

test("npm-top and npm-versions CLIs run end to end against an in-memory registry", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-npm-cli-"));
  try {
    const selectionPath = join(dir, "selection.json");
    const cache = join(dir, "cache");
    const first = await cli(TOP, ["--out", selectionPath, "--cache", cache]);
    assert.equal(first.code, 0, first.stderr);
    assert.match(first.stdout, /Read \d+ candidate names; \d+ had download figures\. \d+ deprecated at latest/);
    const selection = JSON.parse(await readFile(selectionPath, "utf8"));
    validateSelection(selection);
    assert.equal(selection.packages[0].name, "dep-extra");
    assert.ok(!selection.packages.some(({ name }: { name: string }) => name === "pkg-00009"));

    const cached = await cli(TOP, ["--out", join(dir, "again.json"), "--cache", cache]);
    assert.equal(cached.code, 0, cached.stderr);
    assert.equal(await readFile(join(dir, "again.json"), "utf8"), await readFile(selectionPath, "utf8"));

    const latestOut = join(dir, "latest.json");
    const latest = await cli(VERSIONS, [
      "--mode",
      "latest",
      "--selection",
      selectionPath,
      "--cache",
      join(dir, "versions-cache"),
      "--out",
      latestOut,
    ]);
    assert.equal(latest.code, 0, latest.stderr);
    const latestResult = JSON.parse(await readFile(latestOut, "utf8"));
    assert.ok(latestResult.rules.length > 0);
    assert.ok(latestResult.rules.every(({ event }: { event: string }) => event === "deprecated"));

    const recording = join(dir, "recording.json");
    const recorded = await cli(VERSIONS, [
      "--mode",
      "versions",
      "--selection",
      selectionPath,
      "--cache",
      join(dir, "versions-cache"),
      "--record",
      recording,
    ]);
    assert.equal(recorded.code, 0, recorded.stderr);
    const stdoutResult = JSON.parse(recorded.stdout);
    assert.ok(stdoutResult.rules.some(({ id }: { id: string }) => id.endsWith(".major-1.deprecated")));

    const both = await cli(VERSIONS, [
      "--mode",
      "latest",
      "--selection",
      selectionPath,
      "--record",
      recording,
      "--replay",
      recording,
    ]);
    assert.match(both.stderr, /Choose --record or --replay/);

    const replayed = await cli(VERSIONS, ["--mode", "versions", "--selection", selectionPath, "--replay", recording]);
    assert.equal(replayed.code, 0, replayed.stderr);
    assert.deepEqual(JSON.parse(replayed.stdout).rules, stdoutResult.rules);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("CLIs report invalid arguments and incomplete download scans", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-npm-cli-errors-"));
  try {
    const small = await cli(TOP, ["--out", join(dir, "small.json")], { FAKE_NPM_PACKAGES: "40" });
    assert.equal(small.code, 1);
    assert.match(small.stderr, /Only \d+ packages had download figures; need 10000/);

    assert.match((await cli(VERSIONS, [])).stderr, /Choose --mode latest, --mode versions/);
    const bad = join(dir, "bad.json");
    await writeFile(bad, JSON.stringify({ window: { start: "2026-11-28", end: "2026-11-29" } }));
    assert.match((await cli(VERSIONS, ["--mode", "latest", "--selection", bad])).stderr, /seven-day/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("coverage uses the picked names, exact latest observations and every observed version of a major range", async () => {
  const request = {
    name: "request",
    "dist-tags": { latest: "2.88.2" },
    versions: { "2.88.1": { deprecated: "gone" }, "2.88.2": { deprecated: "gone" } },
  };
  const glob = {
    name: "glob",
    "dist-tags": { latest: "11.0.0" },
    versions: { "7.0.0": { deprecated: "legacy" }, "7.1.0": { deprecated: "legacy" }, "11.0.0": {} },
  };
  const context = {
    now: new Date("2026-12-05"),
    async fetchText(url: string) {
      if (url === packageMetadataUrl("request")) return JSON.stringify(request);
      if (url === packageMetadataUrl("glob")) return JSON.stringify(glob);
      throw new ImporterError("HTTP 404");
    },
  };
  const candidates = ["request", "glob"];
  const [latest, versions] = await Promise.all([
    runImporter(npmSelectionImporter("latest", candidates), context),
    runImporter(npmSelectionImporter("versions", candidates), context),
  ]);
  const registry = JSON.parse(await readFile("registry/npm.json", "utf8")) as RegistryV2;
  const rule = registry.rules.find(({ id }) => id === "npm.package.request.deprecated")!;
  const selection = {
    requestedAt: "2026-12-05",
    window: { start: "2026-11-28", end: "2026-12-04" },
    packages: candidates.map((name, index) => ({ name, rank: index + 1, weeklyDownloads: 100 - index })),
  };
  const report = npmDeprecationCoverage(selection, latest, versions, [
    { ...rule, replacements: [{ purl: "pkg:npm/ky", kind: "alternative", name: "ky" }] },
    { ...versions.rules[0]!, vers: "vers:npm/7.1.0" },
  ]);
  assert.deepEqual(report, {
    selectionDate: "2026-12-05",
    downloadWindow: selection.window,
    observedAt: "2026-12-05",
    selected: 2,
    deprecatedAtLatest: 1,
    covered: 1,
    percentCovered: 100,
    coveredWithStructuredReplacement: 1,
    deprecatedMajorRanges: 1,
    coveredMajorRanges: 0,
  });
});
