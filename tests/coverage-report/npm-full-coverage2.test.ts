import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { purlIdentity } from "../../src/purl.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { NPM_FULL_COVERAGE, npmRegistryCoverage, sampleBand } from "../../tools/coverage/npm-full.js";
import { coversPackage } from "../../tools/coverage/top-packages.js";
import { NPM_SELECTION, type NpmSelection } from "../../tools/importers/selection/npm-top.js";
import type { DraftRegistry } from "../../tools/importers/types.js";
import { rule } from "./fixture.js";

const script = resolve("dist/tools/coverage/npm-full.js");
const readJson = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const run = (args: string[], options: { preload?: string; cwd?: string } = {}) =>
  spawnSync(process.execPath, [...(options.preload ? ["--import", options.preload] : []), script, ...args], {
    encoding: "utf8",
    ...(options.cwd ? { cwd: options.cwd } : {}),
  });

test("sampleBand picks a deterministic, rank-annotated sample from the requested band", () => {
  const packages = Array.from({ length: 300 }, (_, index) => ({ name: `pkg-${index}`, weeklyDownloads: 1000 - index }));
  const band = sampleBand(packages, 100, 250);
  assert.equal(band.length, 64);
  assert.deepEqual(band, sampleBand(packages, 100, 250));
  assert.equal(new Set(band.map(({ name }) => name)).size, 64);
  for (const { name, rank } of band) {
    assert.ok(rank >= 101 && rank <= 250);
    assert.equal(name, `pkg-${rank - 1}`);
  }
  assert.equal(sampleBand(packages, 290, 300).length, 10);
  assert.deepEqual(sampleBand(packages, 300, 400), []);
});

test("npmRegistryCoverage counts selected packages that already have a deprecation rule", () => {
  const selection = {
    packages: [
      { name: "left-pad", rank: 1, weeklyDownloads: 5 },
      { name: "request", rank: 2, weeklyDownloads: 4 },
      { name: "lodash", rank: 3, weeklyDownloads: 3 },
    ],
  } as unknown as NpmSelection;
  const npmRule = (id: string, name: string, extra: Partial<RegistryV2Rule> = {}) =>
    rule(id, { ecosystem: "npm", purl: `pkg:npm/${name}`, event: "deprecated", ...extra });
  const registry = {
    rules: [
      npmRule("npm.left-pad", "left-pad"),
      npmRule("npm.left-pad.versions", "left-pad@1.0.0"),
      npmRule("npm.other", "unselected"),
      npmRule("npm.request.usage", "request", { usage: [{ kind: "script", name: "x" }] as never }),
      rule("npm.lodash.eol", { ecosystem: "npm", purl: "pkg:npm/lodash", event: "end-of-life" }),
    ],
  } as unknown as RegistryV2;
  assert.deepEqual(npmRegistryCoverage(selection, registry), {
    selected: 3,
    registryDeprecatedRules: 3,
    selectedPackagesWithRule: 1,
    selectedShareWithRule: 1 / 3,
  });
});

test("the CLI reprints the checked-in survey with fresh registry coverage and refuses half a draft pair", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-npm-full-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const out = join(dir, "out.json");
  const ok = run(["--out", out]);
  assert.equal(ok.status, 0, ok.stderr);
  const written = await readJson<Record<string, unknown>>(out);
  const stored = await readJson<Record<string, unknown>>(NPM_FULL_COVERAGE);
  const selection = await readJson<NpmSelection>(NPM_SELECTION);
  const registry = await readJson<RegistryV2>("registry/npm.json");
  assert.deepEqual(written.registry, npmRegistryCoverage(selection, registry));
  assert.deepEqual(written.survey, stored.survey);
  assert.equal(written.weekly, undefined);

  const piped = run([]);
  assert.equal(piped.status, 0, piped.stderr);
  assert.equal((JSON.parse(piped.stdout) as { registry: unknown }).registry !== undefined, true);

  for (const args of [
    ["--latest", join(dir, "a.json")],
    ["--versions", join(dir, "b.json")],
  ]) {
    const refused = run(args);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /Provide both npm draft files/u);
  }
  const unknown = run(["--survey", join(dir, "missing.json")]);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /ENOENT/u);
});

test("the CLI adds weekly coverage and per-draft outcomes when both npm draft files are given", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-npm-full-weekly-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const selection = await readJson<NpmSelection>(NPM_SELECTION);
  const registry = await readJson<RegistryV2>("registry/npm.json");
  const picked = new Set(selection.packages.map(({ name }) => name));
  const deprecated = registry.rules.filter(({ event, usage }) => event === "deprecated" && !usage?.length);
  const known = deprecated.find((entry) => picked.has(entry.purl.replace(/^pkg:npm\//u, "").split("@")[0] ?? ""));
  assert.ok(known, "the registry has a selected deprecated package");
  const name = known.purl.replace(/^pkg:npm\//u, "").split("@")[0] ?? "";
  const identity = purlIdentity(known.purl);
  const unseen = selection.packages.find(({ name: candidate }) => !deprecated.some((r) => r.purl.includes(candidate)));
  assert.ok(unseen);

  const draft = (id: string, package_: string, extra: Record<string, unknown>): RegistryV2Rule =>
    rule(id, {
      ecosystem: "npm",
      purl: `pkg:npm/${package_}`,
      event: "deprecated",
      ...({ "x-npm": { package: package_, ...extra } } as object),
    });
  const dependencyParents = { "left-pad": "root" };
  const latest: DraftRegistry = {
    importer: "npm-deprecated",
    ecosystem: "npm",
    observedAt: "2026-12-01",
    notes: [],
    dependencyParents,
    rules: [draft("draft.known", name, { latest: "0.0.1" }), draft("draft.unseen", unseen.name, { latest: "1.0.0" })],
  };
  const versions: DraftRegistry = {
    importer: "npm-deprecated-versions",
    ecosystem: "npm",
    observedAt: "2026-12-01",
    notes: [],
    dependencyParents: { "right-pad": "root" },
    rules: [draft("draft.range", name, { versions: ["0.0.1"] })],
  };
  const latestPath = join(dir, "latest.json");
  const versionsPath = join(dir, "versions.json");
  const out = join(dir, "out.json");
  await Promise.all([writeFile(latestPath, JSON.stringify(latest)), writeFile(versionsPath, JSON.stringify(versions))]);
  const result = run(["--latest", latestPath, "--versions", versionsPath, "--out", out]);
  assert.equal(result.status, 0, result.stderr);
  const report = await readJson<{
    weekly: { dependencyParents: Record<string, string>; drafts: { id: string; outcome: string }[] };
  }>(out);
  assert.deepEqual(report.weekly.dependencyParents, { "left-pad": "root", "right-pad": "root" });
  const expected = (id: string, package_: string, version: string) => ({
    id,
    outcome: coversPackage(deprecated, purlIdentity(`pkg:npm/${package_}`), version) ? "covered" : "awaiting-promotion",
  });
  assert.deepEqual(report.weekly.drafts, [
    expected("draft.known", name, "0.0.1"),
    expected("draft.unseen", unseen.name, "1.0.0"),
    expected("draft.range", name, "0.0.1"),
  ]);
  assert.ok(identity.startsWith("pkg:npm/"));

  const mismatched = join(dir, "mismatched.json");
  await writeFile(mismatched, JSON.stringify({ ...versions, observedAt: "2026-12-02" }));
  const refused = run(["--latest", latestPath, "--versions", mismatched, "--out", out]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /same observation day/u);
});

test("the CLI samples bands of a ranking from a stubbed registry and summarizes deprecations", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-npm-full-survey-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const selection = await readJson<NpmSelection>(NPM_SELECTION);
  const survey = join(dir, "survey.json");
  await writeFile(survey, JSON.stringify({ sources: ["https://example.com/ranking"], packages: selection.packages }));
  const preload = join(dir, "stub-fetch.mjs");
  await writeFile(
    preload,
    `const calls = [];
globalThis.fetch = async (input) => {
  const url = typeof input === "string" ? input : input.url;
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  const bucket = [...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 6;
  if (bucket === 0) return new Response("{}", { status: 404 });
  if (bucket === 1) return new Response(JSON.stringify({ name, versions: { "1.0.0": {} } }), { status: 200 });
  const flagged = bucket === 2 ? "use something else" : undefined;
  const versions = bucket === 3
    ? { "1.0.0": { deprecated: "old major" }, "1.1.0": { deprecated: "old major" }, "2.0.0": {} }
    : { "1.0.0": flagged ? { deprecated: flagged } : {} };
  const latest = bucket === 3 ? "2.0.0" : "1.0.0";
  return new Response(JSON.stringify({ name, "dist-tags": { latest }, versions }), { status: 200 });
};
`,
  );
  const result = run(["--survey", survey], { preload });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout) as {
    survey: {
      chosenDepth: number;
      discoverySources: string[];
      bands: {
        depth: number;
        source: string;
        sampleSize: number;
        observed: number;
        latestDeprecated: number;
        wholePackage: number;
        versionLineDrafts: number;
        estimatedDraftsInBand: number | null;
        sampled: { name: string; rank: number; latest?: string }[];
      }[];
    };
    registry: { selected: number };
  };
  assert.equal(report.survey.chosenDepth, 10_000);
  assert.deepEqual(report.survey.discoverySources, ["https://example.com/ranking"]);
  assert.deepEqual(
    report.survey.bands.map(({ depth, source }) => [depth, source]),
    [
      [10_000, "pinned-downloads"],
      [25_000, "npm-search"],
      [50_000, "npm-search"],
      [100_000, "npm-search"],
    ],
  );
  const [first, ...rest] = report.survey.bands;
  assert.ok(first);
  assert.equal(first.sampleSize, 64);
  assert.ok(first.observed > 0 && first.observed < 64, "404 and unversioned packuments are unobserved");
  assert.ok(first.latestDeprecated > 0);
  assert.ok(first.versionLineDrafts > 0);
  assert.ok(first.wholePackage <= first.latestDeprecated);
  assert.ok((first.estimatedDraftsInBand ?? 0) > 0);
  assert.ok(first.sampled.every(({ rank }) => rank > 5_000 && rank <= 10_000));
  for (const band of rest) {
    assert.equal(band.sampleSize, 0);
    assert.equal(band.estimatedDraftsInBand, null);
  }
  assert.equal(report.registry.selected, selection.packages.length);
});
