import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { check } from "../../src/index.js";
import { validateRegistryV2 } from "../../src/registry.js";
import { DEBIAN_SUPPORT_DEPTH_COVERAGE } from "../../tools/coverage/debian-support-depth.js";
import {
  analyzeDebianSupportDepth,
  DEBIAN_SUPPORT_DEPTH_BASELINE_PATH,
  DEBIAN_SUPPORT_DEPTH_CASES_PATH,
  DEBIAN_SUPPORT_DEPTH_ID,
  DEBIAN_SUPPORT_DEPTH_RECORDING_PATH,
  debianSupportClaimsForBuild,
  debianSupportDepthCoverageReport,
  debianSupportDepthEligibleKeys,
  debianSupportDepthImporter,
  debianSupportDepthInputDigest,
  looksLikeDebianSupportPattern,
  matchesDebianSupportPattern,
  parseDebianSupportList,
  readDebianSupportDepthBaseline,
  validateDebianSupportDepthBaseline,
  type DebianSupportDepthCase,
  type DebianSupportRow,
} from "../../tools/importers/debian-support-depth.js";
import { diffDrafts, hasChanges } from "../../tools/importers/diff.js";
import {
  compareDebianVersions,
  debianMadisonUrl,
  debianSupportListArchiveUrl,
  debianSupportListUrl,
  isDebianVersion,
  resolveDebianBinaryBuild,
  resolveDebianSourceBuilds,
  type DebianSourceBuild,
} from "../../tools/importers/distro-packages.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import { importerManifest, manifestFreshness } from "../../tools/importers/manifest.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import {
  DEBIAN_SUPPORT_DEPTH_SELECTION_PATH,
  debianSupportDepthSelectionDigest,
  readDebianSupportDepthSelection,
  serializeDebianSupportDepthSelection,
  validateDebianSupportDepthSelection,
  type DebianSupportDepthInput,
  type DebianSupportDepthSelection,
} from "../../tools/importers/selection/debian-support-depth.js";
import { ImporterError } from "../../tools/importers/types.js";

const DISTRO_REGISTRY = "tests/importers/recordings/debian-support-depth/registry.json";
const COVERAGE_METRIC = DEBIAN_SUPPORT_DEPTH_COVERAGE;
const COMMIT = "4cab597e1ec950561905b97cf29b73e1ebb5e6f8";
const SHA256 = /^[a-f0-9]{64}$/u;

async function json<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

function distributionLayer(purl: string, version: string, asOf: string, release: string) {
  const result = check(purl, version, { asOf, context: { distribution: "debian", release } });
  assert.ok(result.supportContext);
  const layer = result.supportContext.layers.find((entry) => entry.layer === "distribution");
  assert.ok(layer);
  return { status: layer.status, claims: [...layer.claims].sort(), sources: layer.sources };
}

test("frozen selection pins official Debian inputs, cursor, skipped scopes and replay digests", async () => {
  const selection = await readDebianSupportDepthSelection();
  assert.equal(selection.schemaVersion, "ebb.debian-support-depth.selection.v1");
  assert.deepEqual(selection.cursor, { offset: 0, limit: 13, next: null });
  assert.equal(selection.capturedAt, "2026-12-22");
  assert.equal(selection.inputs.length, 13);
  assert.equal(selection.digest, debianSupportDepthSelectionDigest(selection));
  assert.equal(
    serializeDebianSupportDepthSelection(selection),
    await readFile(DEBIAN_SUPPORT_DEPTH_SELECTION_PATH, "utf8"),
  );
  const lists = selection.inputs.filter(({ kind }) => kind === "exception-list");
  assert.deepEqual(lists.map(({ suite }) => suite).sort(), ["bookworm", "bullseye", "trixie"]);
  const targets = selection.inputs.filter(({ kind }) => kind === "source-builds");
  assert.equal(targets.length, 10);
  for (const input of selection.inputs) {
    assert.equal(input.accessedAt, "2026-12-22");
    assert.match(input.sha256, SHA256);
    assert.match(input.pointer, /^\//u);
    if (input.kind === "exception-list") {
      assert.equal(input.url, debianSupportListUrl(input.suite));
      assert.ok(input.url.includes(`/raw/${COMMIT}/`));
      assert.ok(debianSupportListArchiveUrl(input.suite).includes(`/blob/${COMMIT}/`));
    } else {
      assert.ok(input.source);
      assert.equal(input.url, debianMadisonUrl(input.source, input.suite));
      assert.ok(input.url.startsWith("https://api.ftp-master.debian.org/madison?"));
    }
  }
  assert.deepEqual(
    selection.skippedScopes.map(({ scope }) => scope),
    ["bullseye:golang.*", "bookworm:golang.*", "trixie:golang.*"],
  );
  for (const skipped of selection.skippedScopes) assert.ok(skipped.reason.trim());

  const recording = await readRecording(DEBIAN_SUPPORT_DEPTH_RECORDING_PATH);
  assert.equal(recording.importer, DEBIAN_SUPPORT_DEPTH_ID);
  assert.equal(recording.recordedAt, selection.capturedAt);
  assert.equal(recording.responses.length, selection.inputs.length);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    assert.ok(response?.body, input.url);
    assert.equal(createHash("sha256").update(response.body).digest("hex"), input.sha256);
  }

  const baseline = await readDebianSupportDepthBaseline(DEBIAN_SUPPORT_DEPTH_BASELINE_PATH, selection);
  assert.equal(baseline.selectionDigest, selection.digest);
  assert.equal(baseline.inputDigest, debianSupportDepthInputDigest(selection));
  assert.deepEqual(baseline.cursor, selection.cursor);
  assert.equal(baseline.coverageNumerator, 0);
  assert.equal(baseline.coverageDenominator, baseline.eligibleKeys.length);
  assert.equal(baseline.eligibleKeys.length, 39);
  assert.equal(new Set(baseline.eligibleKeys).size, baseline.eligibleKeys.length);
  assert.deepEqual(baseline.coveredKeys, []);
  assert.deepEqual(baseline.claimIds, []);
  assert.deepEqual(baseline.uniqueFacts, { count: 0, keys: [] });

  const manifest = importerManifest.find(({ id }) => id === DEBIAN_SUPPORT_DEPTH_ID);
  assert.ok(manifest);
  assert.equal(manifest.importer.ecosystem, "distro");
  assert.equal(manifest.schedule, "weekly");
  assert.equal(manifest.requestCap, 20);
  assert.equal(manifest.freshnessDays, 30);
  assert.equal(manifest.candidateSource, "selection/debian-support-depth.json");
  assert.equal(manifestFreshness().maxAgeDays[DEBIAN_SUPPORT_DEPTH_ID], 30);

  const tamperedUrl = {
    ...selection,
    inputs: selection.inputs.map((input, index) =>
      index === 3 ? { ...input, url: "https://example.com/madison?package=chromium" } : input,
    ),
  };
  assert.throws(
    () => validateDebianSupportDepthSelection(tamperedUrl),
    /url must be Debian madison for chromium in bullseye/u,
  );
  assert.throws(
    () => validateDebianSupportDepthBaseline({ ...baseline, coverageDenominator: 38 }, selection),
    /coverageDenominator must equal eligibleKeys length/u,
  );
  assert.throws(
    () => validateDebianSupportDepthBaseline({ ...baseline, selectionDigest: "0".repeat(64) }, selection),
    /selectionDigest does not match the selection/u,
  );
});

test("replay resolves exact builds and drafts suite-scoped claims with archived row references", async () => {
  const selection = await readDebianSupportDepthSelection();
  const baseline = await readDebianSupportDepthBaseline(DEBIAN_SUPPORT_DEPTH_BASELINE_PATH, selection);
  const recording = await readRecording(DEBIAN_SUPPORT_DEPTH_RECORDING_PATH);
  const context = replayContext(recording);
  const analysis = await analyzeDebianSupportDepth(selection, context);
  assert.deepEqual(context.unused(), []);

  assert.equal(analysis.builds.length, 39);
  assert.deepEqual(debianSupportDepthEligibleKeys(analysis.builds), baseline.eligibleKeys);
  assert.equal(analysis.claims.length, 49);
  const ids = analysis.claims.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, [...ids].sort());
  for (const claim of analysis.claims) {
    assert.equal(claim.layer, "distribution");
    assert.equal(claim.scope?.distribution, "debian");
    assert.ok(["bullseye", "bookworm", "trixie"].includes(claim.scope?.release ?? ""));
    assert.ok(claim.purl.startsWith("pkg:deb/debian/"));
    assert.equal(claim.sources.length, 2);
    const [listSource, madisonSource] = claim.sources;
    assert.ok(listSource);
    assert.equal(listSource.url, debianSupportListUrl(claim.scope!.release!));
    assert.ok(listSource.url.includes(`/raw/${COMMIT}/`));
    assert.equal(listSource.archiveUrl, debianSupportListArchiveUrl(claim.scope!.release!));
    assert.equal(listSource.archivedAt, selection.capturedAt);
    assert.match(listSource.pointer ?? "", /^\/lines\/\d+$/u);
    assert.ok(madisonSource);
    assert.match(madisonSource.url, /^https:\/\/api\.ftp-master\.debian\.org\/madison\?/u);
    assert.match(madisonSource.pointer ?? "", /^\//u);
  }

  const purls = new Set(analysis.claims.map(({ purl }) => purl));
  assert.equal(purls.has("pkg:deb/debian/rust-openssl"), false);
  assert.equal(purls.has("pkg:deb/debian/rust-sequoia-sqv"), false);
  assert.deepEqual(
    analysis.claims.filter(({ purl }) => purl === "pkg:deb/debian/sqv").map(({ id }) => id),
    ["distro.debian.trixie.sqv.supported"],
  );
  assert.ok(ids.includes("distro.debian.bookworm.librust-openssl-dev.limited"));
  assert.ok(ids.includes("distro.debian.trixie.librust-openssl-dev.limited"));
  assert.ok(!ids.some((id) => id.includes(".lxd.") || id.includes(".freeimage.")));

  assert.deepEqual(
    analysis.malformed.map(({ suite, source }) => `${suite}:${source}`),
    [
      "bullseye:freeimage",
      "bookworm:lxd",
      "bookworm:mbedtls",
      "bookworm:mimetex",
      "bookworm:opennds",
      "bookworm:ruby-saml",
      "bookworm:smb4k",
      "bookworm:wolfssl",
    ],
  );
  for (const malformed of analysis.malformed) {
    assert.match(malformed.pointer, /^\/lines\/\d+$/u);
    assert.ok(malformed.reason.trim());
  }
  assert.deepEqual(analysis.skippedScopes.map(({ scope }) => scope).sort(), [
    "bookworm:golang.*",
    "bullseye:golang.*",
    "trixie:golang.*",
  ]);
  const unresolvedCounts = Object.fromEntries(
    [...new Set(analysis.unresolved.map(({ kind }) => kind))].map((kind) => [
      kind,
      analysis.unresolved.filter((item) => item.kind === kind).length,
    ]),
  );
  assert.deepEqual(unresolvedCounts, {
    "no-exception": 8,
    "malformed-exception": 8,
    "skipped-scope": 3,
  });

  const bullseyeBody = recording.responses.find(({ url }) => url === debianSupportListUrl("bullseye"))!.body!;
  const chromiumLine = bullseyeBody.split("\n").findIndex((line) => line.trim().startsWith("chromium ")) + 1;
  const chromiumClaims = analysis.claims.filter(({ id }) => id.startsWith("distro.debian.bullseye.chromium."));
  assert.ok(chromiumClaims.length >= 3);
  for (const claim of chromiumClaims) assert.equal(claim.sources[0]!.pointer, `/lines/${chromiumLine}`);

  const registry = validateRegistryV2(await readFile(DISTRO_REGISTRY, "utf8"));
  const storedClaims = new Map((registry.supportContext?.claims ?? []).map((claim) => [claim.id, claim]));
  for (const claim of analysis.claims) {
    const stored = storedClaims.get(claim.id);
    assert.ok(stored, claim.id);
    assert.deepEqual(
      { ...stored, sources: stored.sources.map(({ accessedAt: _accessedAt, ...source }) => source) },
      { ...claim, sources: claim.sources.map(({ accessedAt: _accessedAt, ...source }) => source) },
    );
  }
  assert.ok(storedClaims.has("distro.ubuntu.openssl.upstream-3.0.supported"));

  const drafts = await runImporter(debianSupportDepthImporter(selection), replayContext(recording));
  assert.deepEqual(drafts.rules, []);
  assert.equal(drafts.observedAt, selection.capturedAt);
  assert.deepEqual(drafts.supportContext?.claims, analysis.claims);
});

test("Debian metadata resolution preserves epochs, revisions and ambiguous mappings", () => {
  assert.equal(isDebianVersion("2:4.13.13+dfsg-1~deb11u6"), true);
  assert.equal(isDebianVersion("0"), true);
  assert.equal(isDebianVersion("not a version"), false);
  assert.ok(compareDebianVersions("2:1.0-1", "1:9.9-9") > 0);
  assert.ok(compareDebianVersions("1.0-2", "1.0-10") < 0);
  assert.ok(compareDebianVersions("1.0-1~deb11u1", "1.0-1") < 0);

  const madison = [
    {
      demo: {
        oldstable: {
          "1:2.0-1": {
            source: "demo",
            source_version: "1:2.0-1",
            architectures: ["amd64", "all"],
            component: "main",
          },
        },
      },
      "demo-bin": {
        oldstable: {
          "1.0-1": { source: "demo", source_version: "1.0-1", architectures: ["amd64"] },
          "1.0-2": { source: "demo", source_version: "1.0-2", architectures: ["amd64"] },
        },
      },
      "missing-source": {
        oldstable: { "1.0-1": { source_version: "1.0-1", architectures: ["amd64"] } },
      },
      "wrong-source": {
        oldstable: { "1.0-1": { source: "other", source_version: "1.0-1", architectures: ["amd64"] } },
      },
      "source-only": {
        oldstable: { "1.0-1": { source: "demo", source_version: "1.0-1", architectures: ["source"] } },
      },
      "bad-version": {
        oldstable: { "not a version": { source: "demo", source_version: "1.0-1", architectures: ["amd64"] } },
      },
      "no-arch": {
        oldstable: { "1.0-1": { source: "demo", source_version: "1.0-1", architectures: [] } },
      },
      "other-suite": {
        stable: { "1.0-1": { source: "demo", source_version: "1.0-1", architectures: ["amd64"] } },
      },
    },
  ];
  const resolution = resolveDebianSourceBuilds("demo", "bookworm", JSON.stringify(madison));
  assert.deepEqual(
    resolution.builds.map((build) => ({
      binary: build.binary,
      version: build.version,
      source: build.source,
      sourceVersion: build.sourceVersion,
      component: build.component,
      architectures: build.architectures,
      pointer: build.pointer,
    })),
    [
      {
        binary: "demo",
        version: "1:2.0-1",
        source: "demo",
        sourceVersion: "1:2.0-1",
        component: "main",
        architectures: ["amd64", "all"],
        pointer: "/0/demo/oldstable/1:2.0-1",
      },
    ],
  );
  assert.deepEqual(
    resolution.unresolved.map(({ binary, reason }) => ({ binary, reason })),
    [
      { binary: "bad-version", reason: "binary version is not a Debian version" },
      {
        binary: "demo-bin",
        reason: "ambiguous binary mapping at /0/demo-bin/oldstable/1.0-1, /0/demo-bin/oldstable/1.0-2",
      },
      { binary: "missing-source", reason: "build has no Source field" },
      { binary: "no-arch", reason: "architectures must be a non-empty string list" },
      { binary: "wrong-source", reason: "Source field names other, not demo" },
    ],
  );

  const query = {
    binary: "demo",
    suite: "bookworm",
    source: "demo",
    sourceVersion: "1:2.0-1",
    version: "1:2.0-1",
    architecture: "arm64",
  };
  assert.equal(resolveDebianBinaryBuild(resolution.builds, query), resolution.builds[0]);
  assert.equal(resolveDebianBinaryBuild(resolution.builds, { ...query, architecture: "s390x" }), resolution.builds[0]);
  assert.equal(resolveDebianBinaryBuild(resolution.builds, { ...query, architecture: "source" }), undefined);
  assert.equal(
    resolveDebianBinaryBuild([{ ...resolution.builds[0]!, architectures: ["amd64"] }], {
      ...query,
      architecture: "s390x",
    }),
    undefined,
  );
  assert.equal(resolveDebianBinaryBuild(resolution.builds, { ...query, suite: "bullseye" }), undefined);
  assert.equal(resolveDebianBinaryBuild(resolution.builds, { ...query, sourceVersion: "2:2.0-1" }), undefined);
  assert.equal(
    resolveDebianBinaryBuild([...resolution.builds, { ...resolution.builds[0]!, pointer: "/duplicate" }], query),
    undefined,
  );
  assert.throws(
    () => resolveDebianSourceBuilds("demo", "bookworm", "not json"),
    /Unexpected Debian madison response for demo in bookworm/u,
  );
});

test("exception list parsing keeps line pointers, malformed rows and explicit status overrides", () => {
  assert.equal(looksLikeDebianSupportPattern("libsoup2.4"), false);
  assert.equal(looksLikeDebianSupportPattern("python2.7"), false);
  assert.equal(looksLikeDebianSupportPattern("php-horde.*"), true);
  assert.equal(looksLikeDebianSupportPattern("rust.*"), true);
  assert.equal(matchesDebianSupportPattern("php-horde.*", "php-horde-core"), true);
  assert.equal(matchesDebianSupportPattern("php-horde.*", "xphp-horde-core"), false);
  assert.equal(matchesDebianSupportPattern("libsoup2.4", "libsoup2.4"), true);

  const parsed = parseDebianSupportList(
    "bookworm",
    [
      "# comment",
      "",
      "libsoup3 limited Only as client",
      "demo non-supported 1:2.0-1 2024-03-01 Keep on trusted network.",
      "demo supported Fully supported now",
      "broken non-supported 1.0-1 Missing date",
      "bad-version non-supported not-a-version 2024-01-01 Missing version",
      "bad[ limited broken regex",
      "unknown-status unknown",
      "no-status",
    ].join("\n"),
  );
  assert.deepEqual(
    parsed.rows.map(({ kind, source, line, details, lastSupportedVersion, endDate }) => ({
      kind,
      source,
      line,
      details,
      lastSupportedVersion,
      endDate,
    })),
    [
      {
        kind: "limited",
        source: "libsoup3",
        line: 3,
        details: "Only as client",
        lastSupportedVersion: undefined,
        endDate: undefined,
      },
      {
        kind: "non-supported",
        source: "demo",
        line: 4,
        details: "Keep on trusted network.",
        lastSupportedVersion: "1:2.0-1",
        endDate: "2024-03-01",
      },
      {
        kind: "supported",
        source: "demo",
        line: 5,
        details: "Fully supported now",
        lastSupportedVersion: undefined,
        endDate: undefined,
      },
    ],
  );
  assert.deepEqual(
    parsed.malformed.map(({ line, pointer, source, reason }) => ({ line, pointer, source, reason })),
    [
      {
        line: 6,
        pointer: "/lines/6",
        source: "broken",
        reason: "non-supported row needs a Debian last supported version and an ISO end date",
      },
      {
        line: 7,
        pointer: "/lines/7",
        source: "bad-version",
        reason: "non-supported row needs a Debian last supported version and an ISO end date",
      },
      {
        line: 8,
        pointer: "/lines/8",
        source: "bad[",
        reason: "source pattern is not a valid regular expression",
      },
      {
        line: 9,
        pointer: "/lines/9",
        source: "unknown-status",
        reason: 'unknown support status "unknown"',
      },
      {
        line: 10,
        pointer: "/lines/10",
        source: "no-status",
        reason: "row has no support status",
      },
    ],
  );
});

test("literal exception sources match exactly, including plus signs and dots", async () => {
  const listUrl = debianSupportListUrl("bookworm");
  const targets = [
    { source: "libc++", binary: "libcxx-dev" },
    { source: "libsoup2.4", binary: "libsoup2.4" },
    { source: "libsoup2x4", binary: "libsoup2x4" },
  ];
  const madison = (binary: string, source: string) =>
    JSON.stringify([
      {
        [binary]: {
          oldstable: {
            "1.0-1": { source, source_version: "1.0-1", architectures: ["amd64"], component: "main" },
          },
        },
      },
    ]);
  const selection = {
    schemaVersion: "ebb.debian-support-depth.selection.v1",
    selectionQuery: "literal source names",
    cursor: { offset: 0, limit: 4, next: null },
    capturedAt: "2026-12-22",
    inputs: [
      {
        kind: "exception-list",
        suite: "bookworm",
        url: listUrl,
        accessedAt: "2026-12-22",
        sha256: "a".repeat(64),
        pointer: "/",
      },
      ...targets.map(({ source }) => ({
        kind: "source-builds" as const,
        suite: "bookworm" as const,
        source,
        url: debianMadisonUrl(source, "bookworm"),
        accessedAt: "2026-12-22",
        sha256: "b".repeat(64),
        pointer: "/",
      })),
    ],
    skippedScopes: [],
    digest: "0".repeat(64),
  } satisfies DebianSupportDepthSelection;
  const responses = new Map<string, string>([[listUrl, "libc++ limited No TLS\nlibsoup2.4 limited Old client"]]);
  for (const { source, binary } of targets)
    responses.set(debianMadisonUrl(source, "bookworm"), madison(binary, source));
  const analysis = await analyzeDebianSupportDepth(selection, {
    now: new Date("2026-12-22T00:00:00Z"),
    async fetchText(url) {
      const body = responses.get(url);
      if (body === undefined) throw new ImporterError(`unexpected URL ${url}`);
      return body;
    },
  });
  assert.deepEqual(
    analysis.claims.map(({ id }) => id),
    ["distro.debian.bookworm.libcxx-dev.limited", "distro.debian.bookworm.libsoup2.4.limited"],
  );
  assert.deepEqual(
    analysis.unresolved.filter(({ kind }) => kind === "no-exception").map(({ source }) => source),
    ["libsoup2x4"],
  );
});

test("limited and ended exception claims carry suite scope, archived sources and version boundaries", () => {
  const listInput: DebianSupportDepthInput = {
    kind: "exception-list",
    suite: "bookworm",
    url: debianSupportListUrl("bookworm"),
    accessedAt: "2026-12-22",
    sha256: "a".repeat(64),
    pointer: "/",
  };
  const madisonInput: DebianSupportDepthInput = {
    kind: "source-builds",
    suite: "bookworm",
    source: "demo",
    url: debianMadisonUrl("demo", "bookworm"),
    accessedAt: "2026-12-22",
    sha256: "b".repeat(64),
    pointer: "/",
  };
  const build: DebianSourceBuild = {
    suite: "bookworm",
    binary: "demo-tool",
    version: "2:1.0-1",
    source: "demo",
    sourceVersion: "2:1.0-1",
    component: "main",
    architectures: ["amd64"],
    pointer: "/0/demo-tool/oldstable/2:1.0-1",
  };
  const nonSupported: DebianSupportRow = {
    kind: "non-supported",
    suite: "bookworm",
    source: "demo",
    pattern: false,
    line: 7,
    pointer: "/lines/7",
    details: "Keep on trusted network.",
    lastSupportedVersion: "2:1.0-1",
    endDate: "2024-03-01",
  };
  const claims = debianSupportClaimsForBuild({ suite: "bookworm", row: nonSupported, build, listInput, madisonInput });
  assert.deepEqual(
    claims.map(({ id, vers, status, scope, effectiveFrom, effectiveTo }) => ({
      id,
      vers,
      status,
      scope,
      effectiveFrom,
      effectiveTo,
    })),
    [
      {
        id: "distro.debian.bookworm.demo-tool.supported-before-2024-03-01",
        vers: "vers:deb/<=2:1.0-1",
        status: "supported",
        scope: { distribution: "debian", release: "bookworm" },
        effectiveFrom: undefined,
        effectiveTo: "2024-02-29",
      },
      {
        id: "distro.debian.bookworm.demo-tool.ended-2024-03-01",
        vers: "vers:deb/<=2:1.0-1",
        status: "end-of-life",
        scope: { distribution: "debian", release: "bookworm" },
        effectiveFrom: "2024-03-01",
        effectiveTo: undefined,
      },
      {
        id: "distro.debian.bookworm.demo-tool.unsupported-after-last-supported",
        vers: "vers:deb/>2:1.0-1",
        status: "unsupported",
        scope: { distribution: "debian", release: "bookworm" },
        effectiveFrom: undefined,
        effectiveTo: undefined,
      },
    ],
  );
  for (const claim of claims) {
    assert.deepEqual(claim.sources, [
      {
        title: "Debian bookworm security support exceptions",
        url: debianSupportListUrl("bookworm"),
        accessedAt: "2026-12-22",
        archiveUrl: debianSupportListArchiveUrl("bookworm"),
        archivedAt: "2026-12-22",
        pointer: "/lines/7",
      },
      {
        title: "Debian madison metadata for demo in bookworm",
        url: debianMadisonUrl("demo", "bookworm"),
        accessedAt: "2026-12-22",
        pointer: build.pointer,
      },
    ]);
  }
  assert.match(
    claims[0]?.conditions?.[0] ?? "",
    /covers versions up to 2:1\.0-1 through 2024-02-29\. Details: Keep on trusted network\./u,
  );

  const limited = debianSupportClaimsForBuild({
    suite: "bookworm",
    row: {
      kind: "limited",
      suite: "bookworm",
      source: "demo",
      pattern: false,
      line: 8,
      pointer: "/lines/8",
      details: "No server support.",
    },
    build,
    listInput,
    madisonInput,
  });
  assert.equal(limited.length, 1);
  assert.equal(limited[0]!.id, "distro.debian.bookworm.demo-tool.limited");
  assert.equal(limited[0]!.vers, "vers:deb/*");
  assert.equal(limited[0]!.status, "unsupported");
  assert.match(limited[0]?.conditions?.[0] ?? "", /is limited: No server support\./u);

  const supported = debianSupportClaimsForBuild({
    suite: "bookworm",
    row: {
      kind: "supported",
      suite: "bookworm",
      source: "demo",
      pattern: false,
      line: 9,
      pointer: "/lines/9",
      details: "",
    },
    build,
    listInput,
    madisonInput,
  });
  assert.equal(supported.length, 1);
  assert.equal(supported[0]!.id, "distro.debian.bookworm.demo-tool.supported");
  assert.equal(supported[0]!.vers, "vers:deb/*");
  assert.equal(supported[0]!.status, "supported");
  assert.match(supported[0]?.conditions?.[0] ?? "", /records demo as supported\.$/u);
});

test("check applies Debian exceptions only to matching suites and exact version boundaries", async () => {
  const before = distributionLayer("pkg:deb/debian/chromium", "120.0.6099.224-1~deb11u1", "2024-01-22", "bullseye");
  assert.equal(before.status, "supported");
  assert.deepEqual(before.claims, ["distro.debian.bullseye.chromium.supported-before-2024-01-23"]);
  const onDate = distributionLayer("pkg:deb/debian/chromium", "120.0.6099.224-1~deb11u1", "2024-01-23", "bullseye");
  assert.equal(onDate.status, "end-of-life");
  assert.deepEqual(onDate.claims, ["distro.debian.bullseye.chromium.ended-2024-01-23"]);
  const afterVersion = distributionLayer(
    "pkg:deb/debian/chromium",
    "120.0.6099.225-1~deb11u1",
    "2024-01-22",
    "bullseye",
  );
  assert.equal(afterVersion.status, "unsupported");
  assert.deepEqual(afterVersion.claims, ["distro.debian.bullseye.chromium.unsupported-after-last-supported"]);
  assert.equal(
    distributionLayer("pkg:deb/debian/chromium-common", "120.0.6099.224-1~deb11u1", "2024-01-23", "bullseye").status,
    "end-of-life",
  );
  assert.equal(
    distributionLayer("pkg:deb/debian/chromium", "120.0.6099.224-1~deb11u1", "2024-01-22", "bookworm").status,
    "unknown",
  );

  assert.equal(distributionLayer("pkg:deb/debian/dnsdist", "1.7.3-2", "2025-09-30", "bookworm").status, "supported");
  assert.equal(distributionLayer("pkg:deb/debian/dnsdist", "1.7.3-2", "2025-10-01", "bookworm").status, "end-of-life");
  assert.equal(distributionLayer("pkg:deb/debian/dnsdist", "1.7.3-2", "2025-10-01", "trixie").status, "unknown");

  for (const binary of ["samba", "samba-common", "ctdb", "winbind", "libsmbclient"]) {
    const answer = distributionLayer(`pkg:deb/debian/${binary}`, "2:4.13.13+dfsg-1~deb11u6", "2025-01-01", "bullseye");
    assert.equal(answer.status, "unsupported", binary);
    assert.deepEqual(answer.claims, [`distro.debian.bullseye.${binary}.limited`]);
  }
  const sqv = distributionLayer("pkg:deb/debian/sqv", "1.3.0-3+b2", "2025-01-01", "trixie");
  assert.equal(sqv.status, "supported");
  assert.deepEqual(sqv.claims, ["distro.debian.trixie.sqv.supported"]);
  assert.equal(
    distributionLayer("pkg:deb/debian/openssl", "1.1.1w-0+deb11u1", "2025-01-01", "bullseye").status,
    "unknown",
  );
  assert.equal(distributionLayer("pkg:deb/debian/lxd", "5.0.2-5+deb12u6", "2025-01-01", "bookworm").status, "unknown");
  assert.ok(before.sources.some((source) => source.archiveUrl?.includes(`/blob/${COMMIT}/`)));
  assert.ok(before.sources.some((source) => source.pointer?.startsWith("/lines/")));

  const { cases } = await json<{ cases: DebianSupportDepthCase[] }>(DEBIAN_SUPPORT_DEPTH_CASES_PATH);
  for (const item of cases) {
    const layer = distributionLayer(item.purl, item.version, item.asOf, item.context.release);
    assert.equal(layer.status, item.status ?? "unknown", item.id);
    if (item.claims !== undefined) assert.deepEqual(layer.claims, [...item.claims].sort(), item.id);
  }
});

test("checkpointed replay resumes complete responses and partial responses are rejected", async () => {
  const selection = await readDebianSupportDepthSelection();
  const recording = await readRecording(DEBIAN_SUPPORT_DEPTH_RECORDING_PATH);
  const replay = replayContext(recording);
  const importer = debianSupportDepthImporter(selection);
  const full = await importer.import(replay);
  let reads = 0;
  const inner = {
    now: replay.now,
    fetchText(url: string, options?: Parameters<typeof replay.fetchText>[1]) {
      reads++;
      return replay.fetchText(url, options);
    },
  };
  const directory = await mkdtemp(join(tmpdir(), "ebb-debian-support-depth-"));
  try {
    const first = await scanCheckpoint(inner, directory, selection.digest, 2);
    await assert.rejects(importer.import(first), /request cap \(2\) reached/u);
    assert.equal(reads, 2);
    const resumed = await scanCheckpoint(
      { ...inner, now: new Date("2027-01-01T12:00:00Z") },
      directory,
      selection.digest,
      20,
    );
    const result = await importer.import(resumed);
    assert.equal(reads, selection.inputs.length);
    assert.deepEqual(result, full);

    const failing = {
      now: replay.now,
      async fetchText(): Promise<string> {
        throw new ImporterError("source response is incomplete");
      },
    };
    await assert.rejects(debianSupportDepthImporter(selection).import(failing), /source response is incomplete/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("coverage reports unique facts, unresolved records, freshness and precision with idempotent replay", async () => {
  const selection = await readDebianSupportDepthSelection();
  const baseline = await readDebianSupportDepthBaseline(DEBIAN_SUPPORT_DEPTH_BASELINE_PATH, selection);
  const recording = await readRecording(DEBIAN_SUPPORT_DEPTH_RECORDING_PATH);
  const registry = validateRegistryV2(await readFile(DISTRO_REGISTRY, "utf8"));
  const { cases } = await json<{ cases: DebianSupportDepthCase[] }>(DEBIAN_SUPPORT_DEPTH_CASES_PATH);
  const analysis = await analyzeDebianSupportDepth(selection, replayContext(recording));
  const importer = debianSupportDepthImporter(selection);
  const first = await execute(importer, { replay: DEBIAN_SUPPORT_DEPTH_RECORDING_PATH });
  const second = await execute(importer, { replay: DEBIAN_SUPPORT_DEPTH_RECORDING_PATH });
  assert.deepEqual(second, first);
  const diff = diffDrafts(second, registry);
  assert.equal(hasChanges(diff), false);
  assert.equal(diff.supportContext?.added.length, 0);
  assert.equal(diff.supportContext?.changed.length, 0);
  assert.equal(diff.supportContext?.unchanged.length, 49);

  const report = debianSupportDepthCoverageReport({
    selection,
    baseline,
    analysis,
    registry,
    cases,
    measuredAt: selection.capturedAt,
    replayIdentical: JSON.stringify(first) === JSON.stringify(second),
    secondReplayNoChanges: !hasChanges(diff),
  }) as unknown as {
    coverage: { numerator: number; denominator: number; unknowns: number; growth: number };
    uniqueVerifiedFacts: { count: number; baseline: number; growth: number };
    inventoryGrowth: { baselineClaims: number; claims: string[]; addedClaims: string[]; verifiedFacts: number };
    freshness: {
      measuredAt: string;
      maxAgeDays: number;
      oldest: string;
      days: number;
      stale: number;
      sources: unknown[];
    };
    precision: {
      checkedCases: number;
      verifiedCases: number;
      ratio: number;
      cases: { pass: boolean }[];
    };
    replay: { identicalOnRepeat: boolean; secondReplayNoChanges?: boolean };
    unresolvedRecords: { kind: string; reason?: string }[];
    evidence: { title: string; url: string; archiveUrl?: string; pointer?: string }[];
    [key: string]: unknown;
  };
  assert.equal(report.coverage.numerator, 31);
  assert.equal(report.coverage.denominator, 39);
  assert.equal(report.coverage.unknowns, 8);
  assert.equal(report.coverage.growth, 31);
  assert.deepEqual(report.uniqueVerifiedFacts, { count: 31, baseline: 0, growth: 31 });
  assert.equal(report.inventoryGrowth.baselineClaims, 0);
  assert.equal(report.inventoryGrowth.claims.length, 49);
  assert.equal(report.inventoryGrowth.addedClaims.length, 49);
  assert.equal(report.inventoryGrowth.verifiedFacts, 31);
  assert.equal(report.freshness.measuredAt, "2026-12-22");
  assert.equal(report.freshness.maxAgeDays, 30);
  assert.equal(report.freshness.oldest, "2026-12-22");
  assert.equal(report.freshness.days, 0);
  assert.equal(report.freshness.stale, 0);
  assert.equal(report.freshness.sources.length, 13);
  assert.equal(report.precision.checkedCases, 25);
  assert.equal(report.precision.verifiedCases, 25);
  assert.equal(report.precision.ratio, 1);
  assert.ok(report.precision.cases.every(({ pass }) => pass));
  assert.deepEqual(report.replay, { identicalOnRepeat: true, secondReplayNoChanges: true });
  assert.equal(report.unresolvedRecords.filter(({ kind }) => kind === "build").length, 8);
  assert.equal(report.unresolvedRecords.filter(({ kind }) => kind === "malformed-exception").length, 8);
  assert.equal(report.unresolvedRecords.filter(({ kind }) => kind === "skipped-scope").length, 3);
  assert.ok(
    report.unresolvedRecords.some(
      ({ kind, reason }) => kind === "build" && reason === "no Debian bookworm exception applies to chromium",
    ),
  );
  assert.ok(report.evidence.some(({ archiveUrl }) => archiveUrl?.startsWith("https://salsa.debian.org/")));
  assert.ok(report.evidence.some(({ pointer }) => pointer?.startsWith("/lines/")));
  assert.ok(report.evidence.every(({ title, url }) => title.length > 0 && url.startsWith("https://")));

  const checkedIn = await json<unknown>(COVERAGE_METRIC);
  assert.deepEqual(report, checkedIn);
  const directory = await mkdtemp(join(tmpdir(), "ebb-debian-support-depth-coverage-"));
  try {
    const out = join(directory, "report.json");
    execFileSync(process.execPath, ["dist/tools/coverage/debian-support-depth.js", "--out", out], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    assert.equal(await readFile(out, "utf8"), await readFile(COVERAGE_METRIC, "utf8"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  assert.throws(
    () =>
      debianSupportDepthCoverageReport({
        selection,
        baseline: { ...baseline, eligibleKeys: baseline.eligibleKeys.slice(1) },
        analysis,
        registry,
        cases,
        measuredAt: selection.capturedAt,
        replayIdentical: true,
      }),
    /Replay produced different eligible keys/u,
  );
});
