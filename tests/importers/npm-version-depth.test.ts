import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseVers, versContains } from "../../src/vers.js";
import {
  npmVersionDepthImporter,
  npmVersionDepthCoverageReport,
  readNpmVersionDepthBaseline,
  readNpmVersionDepthSnapshots,
  replayNpmVersionSnapshots,
  snapshotNpmPackument,
  compareNpmVersionSnapshots,
  correctionsSummary,
  npmVersionDepthEligibleKeys,
  NPM_VERSION_DEPTH_BASELINE_PATH,
  NPM_VERSION_DEPTH_RECORDING_PATH,
} from "../../tools/importers/npm-version-depth.js";
import { deprecatedMajorRanges, type NpmPackument } from "../../tools/importers/npm-versions.js";
import { NPM_VERSION_DEPTH_COVERAGE } from "../../tools/coverage/npm-version-depth.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import { manifestFreshness, importerManifest } from "../../tools/importers/manifest.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { execute } from "../../tools/importers/run.js";
import {
  readNpmVersionDepthSelection,
  validateNpmVersionDepthSelection,
} from "../../tools/importers/selection/npm-version-depth.js";

const recordingPath = NPM_VERSION_DEPTH_RECORDING_PATH;
const metricPath = NPM_VERSION_DEPTH_COVERAGE;
const coverageScript = "dist/tools/coverage/npm-version-depth.js";
const readJson = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;

test("the frozen selection pins eligible keys, cursor, inputs and digest for replay", async () => {
  const selection = await readNpmVersionDepthSelection();
  const baseline = await readNpmVersionDepthBaseline(NPM_VERSION_DEPTH_BASELINE_PATH, selection);
  assert.deepEqual(selection.cursor, { offset: 0, limit: 3, next: null });
  assert.deepEqual(
    selection.packages.map(({ name, purl }) => [name, purl]),
    [
      ["glob", "pkg:npm/glob"],
      ["rimraf", "pkg:npm/rimraf"],
      ["uuid", "pkg:npm/uuid"],
    ],
  );
  assert.equal(selection.inputs.length, 3);
  assert.ok(
    selection.inputs.every(
      ({ url, accessedAt, sha256, upstreamSha256, pointer }) =>
        url.startsWith("https://registry.npmjs.org/") &&
        accessedAt === "2026-12-22" &&
        /^[a-f0-9]{64}$/u.test(sha256) &&
        /^[a-f0-9]{64}$/u.test(upstreamSha256) &&
        pointer === "/versions",
    ),
  );
  assert.ok(selection.skippedScopes.length >= 3);
  assert.equal(selection.digest, baseline.selectionDigest);
  const inputDigest = createHash("sha256")
    .update(
      selection.inputs.map(({ url, sha256, upstreamSha256 }) => `${url}\n${sha256}\n${upstreamSha256}`).join("\n"),
    )
    .digest("hex");
  assert.equal(baseline.inputDigest, inputDigest);
  assert.equal(baseline.coverageDenominator, 273);
  assert.equal(baseline.coverageNumerator, 249);
  assert.equal(baseline.eligibleKeys.length, 273);
  assert.equal(baseline.coveredKeys.length, 249);
  assert.equal(baseline.eligibleKeys.length - baseline.coveredKeys.length, 24);
  assert.equal(baseline.uniqueFacts.count, 249);
  assert.deepEqual(baseline.uniqueFacts.keys, baseline.coveredKeys);
  assert.throws(
    () => validateNpmVersionDepthSelection({ ...selection, digest: "0".repeat(64) }),
    /digest does not match/u,
  );
  assert.throws(
    () => validateNpmVersionDepthSelection({ ...selection, packages: [...selection.packages, selection.packages[0]] }),
    /repeats|digest does not match/u,
  );

  const recording = await readRecording(recordingPath);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    assert.ok(response?.body, input.url);
    assert.equal(createHash("sha256").update(response.body).digest("hex"), input.sha256, input.url);
    assert.equal((JSON.parse(response.body) as { upstreamSha256: string }).upstreamSha256, input.upstreamSha256);
  }
  const context = replayContext(recording);
  const snapshots = [];
  for (const entry of selection.packages) {
    const packument = await context.fetchText(`https://registry.npmjs.org/${entry.name}`, {
      accept: "application/vnd.npm.install-v1+json",
    });
    snapshots.push(snapshotNpmPackument(entry.name, JSON.parse(packument) as NpmPackument, recording.recordedAt));
  }
  assert.deepEqual(npmVersionDepthEligibleKeys(snapshots), baseline.eligibleKeys);
  const importer = npmVersionDepthImporter(selection);
  const first = await execute(importer, { replay: recordingPath });
  const second = await execute(importer, { replay: recordingPath });
  assert.deepEqual(first, second);
});

test("checkpointed replay resumes complete pages with the original date and preserves the prior snapshot", async () => {
  const selection = await readNpmVersionDepthSelection();
  const importer = npmVersionDepthImporter(selection);
  const recording = await readRecording(recordingPath);
  const replay = replayContext(recording);
  const full = await importer.import(replay);
  let reads = 0;
  const inner = {
    now: replay.now,
    fetchText(url: string, options?: Parameters<typeof replay.fetchText>[1]) {
      reads++;
      return replay.fetchText(url, options);
    },
  };
  const directory = await mkdtemp(join(tmpdir(), "ebb-npm-version-depth-"));
  try {
    const first = await scanCheckpoint(inner, directory, selection.digest, 2);
    await assert.rejects(importer.import(first), /request cap \(2\) reached/u);
    assert.equal(reads, 2);
    const resumed = await scanCheckpoint(
      { ...inner, now: new Date("2027-01-01T12:00:00Z") },
      directory,
      selection.digest,
      10,
    );
    const result = await importer.import(resumed);
    assert.equal(reads, 3);
    assert.deepEqual(result, full);
    assert.ok(result.rules.every((rule) => rule["x-npm"]?.revision));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  const snapshot = snapshotNpmPackument("rimraf", {
    name: "rimraf",
    versions: { "4.0.0": { deprecated: "Old notice" }, "4.3.1": {} },
  });
  const before = JSON.stringify(snapshot);
  await assert.rejects(
    importer.import({
      now: new Date("2026-12-22T12:00:00Z"),
      async fetchText(url) {
        if (url.endsWith("/uuid")) throw new Error("GET uuid failed: HTTP 503");
        return replay.fetchText(url, { accept: "application/vnd.npm.install-v1+json" });
      },
    }),
    /HTTP 503/u,
  );
  assert.equal(JSON.stringify(snapshot), before);
});

test("a flagged middle patch matches while both neighbors and an unflagged prerelease stay clear", () => {
  const ranges = deprecatedMajorRanges({
    versions: {
      "1.0.0": {},
      "1.0.1": { deprecated: "middle patch notice" },
      "1.0.2": {},
      "1.1.0-beta.0": {},
    },
  });
  assert.equal(ranges.length, 1);
  const [range] = ranges;
  assert.equal(range?.vers, "vers:npm/1.0.1");
  assert.deepEqual(range?.versions, ["1.0.1"]);
  assert.equal(range?.message, "middle patch notice");
  assert.equal(versContains(parseVers(range!.vers), "1.0.1"), true);
  assert.equal(versContains(parseVers(range!.vers), "1.0.0"), false);
  assert.equal(versContains(parseVers(range!.vers), "1.0.2"), false);
  assert.equal(versContains(parseVers(range!.vers), "1.1.0-beta.0"), false);
});

test("sparse versions, exclusions and prerelease boundaries round-trip exactly", () => {
  const packument: NpmPackument = {
    versions: {
      "1.0.0": { deprecated: "A" },
      "1.0.1-beta.1": {},
      "1.0.1": { deprecated: "A" },
      "1.0.2": { deprecated: "B" },
      "1.0.3": {},
      "1.0.4": { deprecated: "A" },
      "1.0.5": { deprecated: "A" },
      "2.0.0-beta.1": {},
      "2.0.0": { deprecated: "A" },
      "2.1.0": { deprecated: "A" },
      "2.2.0": {},
    },
  };
  const ranges = deprecatedMajorRanges(packument);
  assert.deepEqual(
    ranges.map(({ vers, message, versions }) => ({ vers, message, versions })),
    [
      { vers: "vers:npm/>=1.0.0|!=1.0.1-beta.1|<=1.0.1", message: "A", versions: ["1.0.0", "1.0.1"] },
      { vers: "vers:npm/1.0.2", message: "B", versions: ["1.0.2"] },
      { vers: "vers:npm/>=1.0.4|<=1.0.5", message: "A", versions: ["1.0.4", "1.0.5"] },
      { vers: "vers:npm/>=2.0.0|<=2.1.0", message: "A", versions: ["2.0.0", "2.1.0"] },
    ],
  );
  for (const range of ranges) {
    const parsed = parseVers(range.vers);
    for (const [version, manifest] of Object.entries(packument.versions ?? {})) {
      const expected = range.versions.includes(version);
      assert.equal(versContains(parsed, version), expected, `${range.vers} ${version}`);
      if (expected) assert.equal(manifest.deprecated, range.message);
    }
  }
  const [first] = ranges;
  assert.equal(versContains(parseVers(first!.vers), "1.0.1-beta.1"), false);
  assert.equal(versContains(parseVers(first!.vers), "1.0.2"), false);
  assert.equal(versContains(parseVers(ranges[2]!.vers), "1.0.6"), false, "future patch stays clear");
  assert.equal(versContains(parseVers(ranges[3]!.vers), "2.1.1"), false, "future patch stays clear");
});

test("the importer keeps exact versions, messages and raw source revisions independently of dist-tags", async () => {
  const selection = await readNpmVersionDepthSelection();
  const result = await execute(npmVersionDepthImporter(selection), { replay: recordingPath });
  assert.deepEqual(
    result.rules.map(({ id }) => id),
    [
      "npm.package.glob.major-1.deprecated",
      "npm.package.rimraf.major-1.deprecated",
      "npm.package.rimraf.major-4.deprecated",
      "npm.package.uuid.major-0.deprecated",
      "npm.package.uuid.major-7.deprecated",
    ],
  );
  const byId = new Map(result.rules.map((rule) => [rule.id, rule]));
  const glob = byId.get("npm.package.glob.major-1.deprecated")!;
  assert.equal(glob.vers, "vers:npm/>=1.1.0|<=13.0.7");
  assert.equal(glob.title, "glob majors 1–13 are deprecated");
  assert.equal(
    glob.summary,
    "Old versions of glob are not supported, and contain widely publicized security vulnerabilities, which have been fixed in the current version. Please update. Support for old versions may be purchased (at exorbitant rates) by contacting i@izs.me",
  );
  assert.ok(Array.isArray(glob["x-npm"]?.versions));
  assert.equal((glob["x-npm"]?.versions as string[]).length, 169);
  assert.ok((glob["x-npm"]?.versions as string[]).includes("12.0.0"));
  assert.ok((glob["x-npm"]?.versions as string[]).includes("13.0.7"));
  assert.ok(!(glob["x-npm"]?.versions as string[]).includes("14.0.0"));
  assert.equal(glob["x-npm"]?.message, glob.summary);
  assert.equal(glob["x-npm"]?.revision, "2026-12-19T05:39:20.148Z");
  assert.match(String(glob["x-npm"]?.sourceDigest), /^[a-f0-9]{64}$/u);
  assert.equal(glob.sources[0]?.url, "https://registry.npmjs.org/glob");

  const rimraf = byId.get("npm.package.rimraf.major-4.deprecated")!;
  assert.equal(rimraf.vers, "vers:npm/>=4.0.0|<=4.3.0");
  assert.equal(rimraf.title, "rimraf major 4 is deprecated");
  assert.equal(
    rimraf.summary,
    "Please upgrade to 4.3.1 or higher to fix a potentially damaging issue regarding symbolic link following. See https://github.com/isaacs/rimraf/issues/259 for details.",
  );
  assert.deepEqual(rimraf["x-npm"]?.versions, [
    "4.0.0",
    "4.0.1",
    "4.0.2",
    "4.0.3",
    "4.0.4",
    "4.0.5",
    "4.0.6",
    "4.0.7",
    "4.1.0",
    "4.1.1",
    "4.1.2",
    "4.1.3",
    "4.1.4",
    "4.2.0",
    "4.3.0",
  ]);
  assert.ok(rimraf.noSuccessor);
  assert.equal(rimraf["x-npm"]?.revision, "2026-12-20T18:55:01.164Z");
  for (const rule of result.rules) {
    assert.equal(typeof rule["x-npm"]?.message, "string");
    assert.match(String(rule["x-npm"]?.revision), /\S/u);
    assert.match(String(rule["x-npm"]?.sourceDigest), /^[a-f0-9]{64}$/u);
  }
});

test("replaying removals and message changes preserves earlier snapshots and reports corrections", async () => {
  const file = await readNpmVersionDepthSnapshots();
  const original = JSON.stringify(file);
  const replayed = replayNpmVersionSnapshots(file.snapshots);
  assert.equal(JSON.stringify(file), original, "replay must not rewrite the input snapshots");
  assert.deepEqual(replayed[0]?.corrections, { withdrawn: [], changed: [], added: [], unchanged: [] });
  assert.deepEqual(replayed[1]?.corrections.changed, [
    { version: "4.0.0", previous: "Old notice", current: "New notice" },
  ]);
  assert.deepEqual(replayed[2]?.corrections.withdrawn, [{ version: "4.0.0", previous: "New notice" }]);
  assert.deepEqual(replayed[2]?.corrections.added, [{ version: "4.2.0", current: "Newly flagged" }]);
  assert.deepEqual(replayed[2]?.corrections.unchanged, ["4.1.0"]);
  assert.deepEqual(replayed[3]?.corrections, {
    withdrawn: [],
    changed: [],
    added: [],
    unchanged: ["4.1.0", "4.2.0"],
  });
  assert.equal(replayed[0]?.snapshot.versions.find(({ version }) => version === "4.0.0")?.message, "Old notice");
  assert.equal(replayed[1]?.snapshot.versions.find(({ version }) => version === "4.0.0")?.message, "New notice");
  assert.equal(replayed[2]?.snapshot.versions.find(({ version }) => version === "4.0.0")?.message, undefined);
  const identical = compareNpmVersionSnapshots(file.snapshots[2]!, file.snapshots[2]!);
  assert.deepEqual(identical.withdrawn, []);
  assert.deepEqual(identical.changed, []);
  assert.deepEqual(identical.added, []);
  assert.deepEqual(correctionsSummary(file), {
    snapshots: 4,
    withdrawn: 1,
    changed: 1,
    added: 1,
    unchanged: 4,
  });
});

test("coverage shows new unique facts, unresolved records, freshness and precision with idempotent replay", async () => {
  const selection = await readNpmVersionDepthSelection();
  const baseline = await readNpmVersionDepthBaseline(NPM_VERSION_DEPTH_BASELINE_PATH, selection);
  const snapshotsFile = await readNpmVersionDepthSnapshots();
  const recording = await readRecording(recordingPath);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    assert.ok(response?.body, input.url);
    assert.equal(createHash("sha256").update(response.body).digest("hex"), input.sha256, input.url);
    assert.equal((JSON.parse(response.body) as { upstreamSha256: string }).upstreamSha256, input.upstreamSha256);
  }
  const context = replayContext(recording);
  const snapshots = [];
  for (const entry of selection.packages) {
    const packument = await context.fetchText(`https://registry.npmjs.org/${entry.name}`, {
      accept: "application/vnd.npm.install-v1+json",
    });
    snapshots.push(snapshotNpmPackument(entry.name, JSON.parse(packument) as NpmPackument, recording.recordedAt));
  }
  const [registry, cases] = await Promise.all([
    readJson<{ rules: [] }>("tests/importers/recordings/npm-version-depth/registry.json"),
    readJson<{ cases: { purl: string; version: string; rules: string[] }[] }>(
      "tests/importers/recordings/npm-version-depth/cases.json",
    ),
  ]);
  const report = npmVersionDepthCoverageReport({
    selection,
    baseline,
    snapshots,
    registry,
    cases: cases.cases,
    measuredAt: selection.capturedAt,
    corrections: correctionsSummary(snapshotsFile),
    replayIdentical: true,
  });
  assert.deepEqual(report, await readJson(metricPath));
  const measured = report as unknown as Record<string, unknown>;
  assert.deepEqual(
    npmVersionDepthCoverageReport({
      selection,
      baseline,
      snapshots,
      registry,
      cases: cases.cases,
      measuredAt: selection.capturedAt,
      corrections: correctionsSummary(snapshotsFile),
      replayIdentical: true,
    }),
    report,
    "a second replay changes no data",
  );
  const coverage = measured.coverage as {
    numerator: number;
    denominator: number;
    unknowns: number;
    rate: number;
    growth: number;
    items: { state: string; key: string; rules: string[]; evidence: { url: string }[] }[];
  };
  assert.equal(coverage.denominator, 273);
  assert.equal(coverage.numerator, 264);
  assert.equal(coverage.unknowns, 9);
  assert.equal(coverage.growth, 15);
  assert.equal(Math.round(coverage.rate * 1000) / 1000, 0.967);
  assert.equal((measured.unresolvedRecords as { key: string }[]).length, 9);
  assert.equal((measured.uniqueVerifiedFacts as { count: number }).count, 264);
  assert.equal((measured.uniqueVerifiedFacts as { baseline: number }).baseline, 249);
  assert.equal((measured.uniqueVerifiedFacts as { growth: number }).growth, 15);
  assert.equal(
    (measured.inventoryGrowth as { addedRules: string[] }).addedRules.includes("npm.package.rimraf.major-4.deprecated"),
    true,
  );
  assert.equal((measured.freshness as { stale: number }).stale, 0);
  assert.equal((measured.precision as { ratio: number }).ratio, 1);
  assert.ok((measured.precision as { checkedCases: number }).checkedCases > 0);
  assert.equal((measured.replay as { identicalOnRepeat: boolean }).identicalOnRepeat, true);
  assert.deepEqual(measured.corrections, { snapshots: 4, withdrawn: 1, changed: 1, added: 1, unchanged: 4 });
  const evidence = measured.evidence as { url: string; archiveUrl?: string }[];
  assert.ok(evidence.length > 0);
  assert.ok(evidence.every(({ url }) => url.startsWith("https://")));
  assert.ok(evidence.some(({ url }) => url === "https://registry.npmjs.org/rimraf"));

  // The promoted registry covers the previously unresolved records and keeps a matching/nonmatching case pair.
  const rules = registry.rules as { id: string; purl: string; event: string; vers: string }[];
  const globRule = rules.find(({ id }) => id === "npm.package.glob.major-1.deprecated")!;
  assert.equal(versContains(globRule.vers, "11.1.0"), true);
  assert.equal(versContains(globRule.vers, "15.0.0"), false);
  assert.deepEqual(
    (measured.unresolvedRecords as { key: string }[]).map(({ key }) => key),
    [
      "pkg:npm/glob@12.0.0",
      "pkg:npm/glob@13.0.0",
      "pkg:npm/glob@13.0.1",
      "pkg:npm/glob@13.0.2",
      "pkg:npm/glob@13.0.3",
      "pkg:npm/glob@13.0.4",
      "pkg:npm/glob@13.0.5",
      "pkg:npm/glob@13.0.6",
      "pkg:npm/glob@13.0.7",
    ],
  );
  const rimrafRule = rules.find(({ id }) => id === "npm.package.rimraf.major-4.deprecated")!;
  assert.equal(rimrafRule.vers, "vers:npm/>=4.0.0|<=4.3.0");
  assert.equal(versContains(rimrafRule.vers, "4.3.0"), true);
  assert.equal(versContains(rimrafRule.vers, "4.3.1"), false);
  assert.ok(
    cases.cases.some(
      (item) =>
        item.purl === "pkg:npm/rimraf" &&
        item.version === "4.3.0" &&
        item.rules.includes("npm.package.rimraf.major-4.deprecated"),
    ),
  );
  assert.ok(
    cases.cases.some((item) => item.purl === "pkg:npm/rimraf" && item.version === "4.3.1" && item.rules.length === 0),
  );

  const entry = importerManifest.find(({ id }) => id === "npm-version-depth");
  assert.ok(entry);
  assert.equal(entry.schedule, "weekly");
  assert.equal(entry.requestCap, 3);
  assert.equal(manifestFreshness().maxAgeDays["npm-version-depth"], 30);
  const freshness = await readJson<{ maxAgeDays: Record<string, number> }>("tools/importers/freshness.json");
  assert.equal(freshness.maxAgeDays["npm-version-depth"], 30);
});

test("coverage CLI writes the checked-in report", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-npm-version-depth-cli-"));
  try {
    const out = join(directory, "report.json");
    execFileSync(process.execPath, [coverageScript, "--out", out], { cwd: process.cwd(), encoding: "utf8" });
    assert.equal(await readFile(out, "utf8"), await readFile(metricPath, "utf8"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
