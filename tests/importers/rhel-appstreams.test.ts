import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { check } from "../../src/index.js";
import type { RegistryV2 } from "../../src/registry.js";
import { RHEL_APPSTREAMS_COVERAGE } from "../../tools/coverage/rhel-appstreams.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import { importerManifest, manifestFreshness } from "../../tools/importers/manifest.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import {
  RHEL_APPSTREAMS_BASELINE_PATH,
  RHEL_APPSTREAMS_RECORDING_PATH,
  RHEL_APPSTREAMS_SNAPSHOTS_PATH,
  monthEnd,
  parseRetiredRollingPage,
  parseRhelAppstreamsPage,
  parseRhelPlatforms,
  readRhelAppstreamsBaseline,
  readRhelAppstreamsSnapshots,
  refreshRhelAppstreams,
  rhelAppstreamsCoverageReport,
  rhelAppstreamsImporter,
  validateRhelAppstreamsBaseline,
  validateRhelAppstreamsSnapshots,
  writeExpectedDraftHash,
} from "../../tools/importers/rhel-appstreams.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import {
  rhelAppstreamsSources,
  validateRhelAppstreamsSelection,
  readRhelAppstreamsSelection,
} from "../../tools/importers/selection/rhel-appstreams.js";

const metricPath = RHEL_APPSTREAMS_COVERAGE;
const coverageScript = "dist/tools/coverage/rhel-appstreams.js";
const readJson = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const isDocsRedHatUrl = (url: string) => new URL(url).hostname === "docs.redhat.com";

async function replaySources() {
  const selection = await readRhelAppstreamsSelection();
  const recording = await readRecording(RHEL_APPSTREAMS_RECORDING_PATH);
  const context = replayContext(recording);
  const appstreamsBody = await context.fetchText(rhelAppstreamsSources.appstreams.url, { accept: "text/html" });
  const retiredBody = await context.fetchText(rhelAppstreamsSources.retiredRolling.url, { accept: "text/html" });
  const lifecycleBody = await context.fetchText(rhelAppstreamsSources.lifecycle.url);
  assert.deepEqual(context.unused(), []);
  return {
    selection,
    recording,
    appstreams: parseRhelAppstreamsPage(appstreamsBody),
    retired: parseRetiredRollingPage(retiredBody),
    platforms: parseRhelPlatforms(lifecycleBody),
    appstreamsBody,
    retiredBody,
    lifecycleBody,
  };
}

test("the frozen selection pins eligible keys, cursor, inputs and digest for replay", async () => {
  const selection = await readRhelAppstreamsSelection();
  const baseline = await readRhelAppstreamsBaseline(RHEL_APPSTREAMS_BASELINE_PATH, selection);
  assert.deepEqual(selection.cursor, { offset: 0, limit: 13, next: null });
  assert.equal(selection.entries.length, 13);
  assert.equal(selection.inputs.length, 3);
  assert.ok(
    selection.inputs.every(
      ({ url, accessedAt, sha256: digest, pointer }) =>
        url.startsWith("https://access.redhat.com/") &&
        accessedAt >= baseline.capturedAt &&
        /^[a-f0-9]{64}$/u.test(digest) &&
        (pointer === "/tables" || pointer === "/data"),
    ),
  );
  assert.ok(selection.skippedScopes.length >= 4);
  assert.equal(selection.digest, baseline.selectionDigest);
  assert.equal(baseline.coverageDenominator, 13);
  assert.equal(baseline.coverageNumerator, 0);
  assert.equal(baseline.eligibleKeys.length, 13);
  assert.deepEqual(baseline.coveredKeys, []);
  assert.deepEqual(baseline.claimIds, []);
  assert.equal(baseline.uniqueFacts.count, 0);
  assert.throws(
    () => validateRhelAppstreamsSelection({ ...selection, digest: "0".repeat(64) }),
    /digest does not match/u,
  );
  assert.throws(
    () =>
      validateRhelAppstreamsSelection({
        ...selection,
        entries: [...selection.entries, selection.entries[0]],
      }),
    /repeats|digest does not match/u,
  );
  assert.throws(
    () => validateRhelAppstreamsBaseline({ ...baseline, coverageDenominator: 12 }, selection),
    /coverageDenominator/u,
  );

  const recording = await readRecording(RHEL_APPSTREAMS_RECORDING_PATH);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    assert.ok(response?.body, input.url);
    assert.equal(sha256(response.body), input.sha256, input.url);
  }
  const importer = rhelAppstreamsImporter(selection);
  const first = await execute(importer, { replay: RHEL_APPSTREAMS_RECORDING_PATH });
  const second = await execute(importer, { replay: RHEL_APPSTREAMS_RECORDING_PATH });
  assert.deepEqual(first, second);
  assert.deepEqual(first.rules, []);
  assert.equal(first.supportContext?.claims.length, 13);
  assert.match(first.notes.join("\n"), /rhel8\/dotnet\/8\.0/u);
  assert.match(first.notes.join("\n"), /rhel8\/389-ds\/1\.4/u);
  assert.equal(importerManifest.find(({ id }) => id === "rhel-appstreams")?.schedule, "manual");
  assert.equal(manifestFreshness().maxAgeDays["rhel-appstreams"], 90);
  const refreshWorkflow = await readFile(".github/workflows/rhel-appstreams.yml", "utf8");
  assert.match(refreshWorkflow, /schedule:/u);
  assert.match(refreshWorkflow, /--record/u);
  assert.match(refreshWorkflow, /automation\/rhel-appstreams/u);

  const snapshots = await readRhelAppstreamsSnapshots(RHEL_APPSTREAMS_SNAPSHOTS_PATH);
  assert.equal(snapshots.lifecycle.complete, true);
  assert.equal(snapshots.historical.complete, true);
  assert.equal(snapshots.constraints.complete, true);
  const php81 = snapshots.lifecycle.rows.find(
    (row) => row.osMajor === "9" && row.module === "php" && row.stream === "8.1",
  );
  assert.deepEqual(
    php81 && {
      kind: php81.kind,
      releaseMonth: php81.releaseMonth,
      deadlineMonth: php81.deadlineMonth,
      pointer: php81.pointer,
    },
    {
      kind: "short-lived",
      releaseMonth: "2022-11",
      deadlineMonth: "2025-05",
      pointer: "/tables/3/rows/36",
    },
  );
  const rolling = snapshots.lifecycle.rows.find((row) => row.osMajor === "9" && row.module === "go");
  assert.ok(rolling?.notes.some((note) => /differs from data-order 2023-05/u.test(note)));
  const retired = snapshots.historical.rows.find(
    (row) => row.osMajor === "9" && row.module === "go" && row.stream === "1.17.12",
  );
  assert.equal(retired?.deadlineMonth, "2022-11");
  assert.ok(retired?.notes.some((note) => /architectures/u.test(note)));
  assert.deepEqual(snapshots.constraints.platforms, [
    { osMajor: "8", ga: "2019-05-07", maintenanceEnd: "2029-05-31" },
    { osMajor: "9", ga: "2022-05-18", maintenanceEnd: "2032-05-31" },
    { osMajor: "10", ga: "2025-05-20", maintenanceEnd: "2035-05-31" },
  ]);
  assert.deepEqual(
    snapshots.constraints.unresolved.map(({ key }) => key),
    ["rhel8/dotnet/8.0", "rhel8/389-ds/1.4"],
  );
  assert.ok(
    snapshots.constraints.aliases.some(({ key, purl }) => key === "rhel10/php/8.4" && purl === "pkg:rpm/redhat/php8.4"),
  );
  assert.throws(
    () => validateRhelAppstreamsSnapshots({ ...snapshots, lifecycle: { ...snapshots.lifecycle, sha256: "x" } }),
    /sha256/u,
  );
});

test("stream table parsing preserves row text, sortable dates and notes, and rejects partial tables", async () => {
  assert.equal(monthEnd("2025-05"), "2025-05-31");
  assert.equal(monthEnd("2024-02"), "2024-02-29");
  assert.equal(monthEnd("2025-11"), "2025-11-30");
  const html =
    "<h1>Red Hat Enterprise Linux 9 Application Streams</h1><h2>RHEL 9 Application Streams Release Life Cycle</h2><table>" +
    "<tr><th>Application Stream</th><th>Release Date</th><th>Retirement Date</th><th>Release</th></tr>" +
    '<tr><td>PHP 8.1</td><td data-order="2022-11">Nov 2022</td><td data-order="2025-05">May 2025</td><td>9.0</td></tr>' +
    "</table>";
  const parsed = parseRhelAppstreamsPage(html);
  assert.equal(parsed.complete, false);
  assert.match(parsed.notes.join("\n"), /incomplete/u);
  assert.deepEqual(
    parsed.rows.map(({ osMajor, kind, module, stream, releaseMonth, deadlineMonth, pointer }) => ({
      osMajor,
      kind,
      module,
      stream,
      releaseMonth,
      deadlineMonth,
      pointer,
    })),
    [
      {
        osMajor: "9",
        kind: "short-lived",
        module: "php",
        stream: "8.1",
        releaseMonth: "2022-11",
        deadlineMonth: "2025-05",
        pointer: "/tables/0/rows/1",
      },
    ],
  );
  const mismatched = parseRhelAppstreamsPage(
    html.replace('data-order="2025-05">May 2025', 'data-order="2025-06">May 2025'),
  );
  assert.match(mismatched.rows[0]?.notes.join("\n") ?? "", /differs from data-order 2025-06/u);
  assert.equal(parseRhelAppstreamsPage("<html><body>empty</body></html>").complete, false);
  const malformed = parseRhelAppstreamsPage(
    html
      .replace("<h1>Red Hat Enterprise Linux 9 Application Streams</h1>", "<h1>Unknown</h1>")
      .replace("RHEL 9 Application Streams Release Life Cycle", "Unknown"),
  );
  assert.equal(malformed.complete, false);
  assert.match(malformed.notes.join("\n"), /could not identify the RHEL major/u);
  assert.throws(() => parseRhelPlatforms("{"), /not valid JSON/u);
  assert.throws(
    () => parseRhelPlatforms(JSON.stringify({ data: [{ name: "Red Hat Enterprise Linux", versions: [] }] })),
    /incomplete/u,
  );
});

test("check returns retired stream versus live sibling on one host release and constrains inheritance", async () => {
  const status = (purl: string, version: string, options: Parameters<typeof check>[2]) => {
    const result = check(purl, version, options);
    assert.ok(result.supportContext);
    return result.supportContext.layers.find(({ layer }) => layer === "distribution")!;
  };
  const php81 = {
    distribution: "redhat",
    release: "9",
    stream: "8.1",
  };
  const php82 = { ...php81, stream: "8.2" };
  const retired = status("pkg:rpm/redhat/php", "8.1.10-1.el9", { context: php81 });
  const live = status("pkg:rpm/redhat/php", "8.2.5-1.el9", { context: php82 });
  assert.equal(retired.status, "end-of-life");
  assert.equal(live.status, "supported");
  assert.ok(retired.claims.includes("distro.redhat.appstream.rhel9.php.8.1.end-of-life"));
  assert.deepEqual(live.claims, ["distro.redhat.appstream.rhel9.php.8.2.supported"]);
  assert.equal(
    status("pkg:rpm/redhat/php", "8.1.10-1.el9", { asOf: "2024-01-01", context: php81 }).status,
    "supported",
  );
  assert.equal(
    status("pkg:rpm/redhat/php", "8.1.10-1.el9", { asOf: "2025-06-01", context: php81 }).status,
    "end-of-life",
  );
  assert.equal(status("pkg:rpm/redhat/php", "8.2.5-1.el9", { asOf: "2029-06-01", context: php82 }).status, "unknown");
  const sameDayLive = status("pkg:rpm/redhat/php", "8.4.0-1.el9", {
    asOf: "2026-12-22",
    context: { ...php81, stream: "8.4" },
  });
  assert.equal(sameDayLive.status, "supported");
  assert.equal(
    status("pkg:rpm/redhat/php", "8.1.10-1.el9", { asOf: "2026-12-22", context: php81 }).status,
    "end-of-life",
  );
  const missingStream = status("pkg:rpm/redhat/php", "8.1.10-1.el9", {
    context: { distribution: "redhat", release: "9" },
  });
  assert.equal(missingStream.status, "unknown");
  assert.deepEqual(missingStream.claims, []);
  assert.deepEqual(missingStream.conditions, []);
  assert.deepEqual(missingStream.sources, []);
  assert.equal(
    status("pkg:rpm/redhat/php", "8.1.10-1.el9", {
      context: { distribution: "redhat", release: "10", stream: "8.1" },
    }).status,
    "unknown",
  );
  assert.equal(
    status("pkg:rpm/redhat/php", "8.2.5-1.el9", { context: php81 }).status,
    "unknown",
    "a version outside the stream range does not match",
  );
  assert.equal(
    status("pkg:rpm/redhat/php", "8.4.0-1.el10", { context: { distribution: "redhat", release: "10", stream: "8.3" } })
      .status,
    "unknown",
  );

  const fullLife = status("pkg:rpm/redhat/postgresql-server", "13.14-1.el9", {
    context: { distribution: "redhat", release: "9", stream: "13" },
  });
  assert.equal(fullLife.status, "supported");
  assert.ok(fullLife.sources.some(({ url }) => url === rhelAppstreamsSources.appstreams.url));
  assert.ok(fullLife.sources.some(({ url }) => url === rhelAppstreamsSources.lifecycle.url));
  assert.ok(fullLife.sources.some(({ url }) => isDocsRedHatUrl(url)));
  assert.match(fullLife.conditions.join("\n"), /inherits the RHEL 9 maintenance support end date 2032-05-31/u);
  const rolling = status("pkg:rpm/redhat/go-toolset", "1.26.7-1.el9", {
    context: { distribution: "redhat", release: "9", stream: "1.26.7" },
  });
  assert.equal(rolling.status, "supported");
  assert.ok(rolling.sources.some(({ url }) => url === rhelAppstreamsSources.lifecycle.url));
  assert.ok(rolling.sources.some(({ url }) => isDocsRedHatUrl(url)));
  const retiredRolling = status("pkg:rpm/redhat/go-toolset", "1.17.12-1.el9", {
    context: { distribution: "redhat", release: "9", stream: "1.17.12" },
  });
  assert.equal(retiredRolling.status, "end-of-life");
  assert.ok(retiredRolling.sources.some(({ url }) => url === rhelAppstreamsSources.retiredRolling.url));
  assert.equal(
    status("pkg:rpm/redhat/go-toolset", "1.26.8-1.el9", {
      context: { distribution: "redhat", release: "9", stream: "1.26.7" },
    }).status,
    "unknown",
  );
  const php10 = status("pkg:rpm/redhat/php8.4", "8.4.0-1.el10", {
    context: { distribution: "redhat", release: "10", stream: "8.4" },
  });
  assert.equal(php10.status, "supported");
  assert.ok(php10.sources.some(({ url }) => isDocsRedHatUrl(url)));
  assert.equal(
    status("pkg:rpm/redhat/dotnet-sdk-8.0", "8.0.0-1.el8", {
      context: { distribution: "redhat", release: "8", stream: "8.0" },
    }).status,
    "unknown",
  );
  assert.equal(
    status("pkg:rpm/redhat/389-ds-base", "1.4.3-1.el8", {
      context: { distribution: "redhat", release: "8", stream: "1.4" },
    }).status,
    "unknown",
  );

  const registry = await readJson<RegistryV2>("registry/distro.json");
  const claims = registry.supportContext?.claims ?? [];
  assert.ok(
    claims.some(({ id }) => id.startsWith("distro.ubuntu.")),
    "existing claims stay in place",
  );
  assert.equal(claims.filter(({ id }) => id.startsWith("distro.redhat.appstream.")).length, 13);
  assert.ok(
    claims.filter(({ id }) => id.startsWith("distro.redhat.appstream.")).every(({ layer }) => layer === "distribution"),
  );
});

test("checkpointed replay resumes with the original date and rejects partial or malformed pages", async () => {
  const selection = await readRhelAppstreamsSelection();
  const recording = await readRecording(RHEL_APPSTREAMS_RECORDING_PATH);
  const replay = replayContext(recording);
  const importer = rhelAppstreamsImporter(selection);
  const full = await importer.import(replay);
  let reads = 0;
  const inner = {
    now: replay.now,
    fetchText(url: string, options?: Parameters<typeof replay.fetchText>[1]) {
      reads++;
      return replay.fetchText(url, options);
    },
  };
  const directory = await mkdtemp(join(tmpdir(), "ebb-rhel-appstreams-"));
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
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  const sources = await replaySources();
  const partialImporter = rhelAppstreamsImporter(sources.selection);
  const consume = async (html: string) => {
    const context = replayContext(sources.recording);
    await assert.rejects(
      partialImporter.import({
        ...context,
        async fetchText(url: string, options?: Parameters<typeof context.fetchText>[1]) {
          return url === rhelAppstreamsSources.appstreams.url ? html : context.fetchText(url, options);
        },
      }),
      /page response is incomplete/u,
    );
  };
  await consume("<html><body><h1>RHEL 9</h1></body></html>");
  const badColumns = sources.appstreamsBody.replace(
    /<th scope="col">Retirement Date<\/th>/u,
    '<th scope="col">Retirement Date</th><th scope="col">Extra</th>',
  );
  assert.notEqual(badColumns, sources.appstreamsBody);
  assert.equal(parseRhelAppstreamsPage(badColumns).complete, false);
  await consume(badColumns);
  const badRow = sources.appstreamsBody.replace(/(<td>PHP 8\.1<\/td>[\s\S]*?)<\/tr>/u, "$1<td>extra</td></tr>");
  assert.notEqual(badRow, sources.appstreamsBody);
  const badRowParse = parseRhelAppstreamsPage(badRow);
  assert.equal(badRowParse.complete, false);
  assert.match(badRowParse.notes.join("\n"), /expected 4 cells, found 5/u);
  await consume(badRow);
});

test("coverage shows new unique facts, unresolved records, freshness and precision with idempotent replay", async () => {
  const sources = await replaySources();
  const selection = sources.selection;
  const baseline = await readRhelAppstreamsBaseline(RHEL_APPSTREAMS_BASELINE_PATH, selection);
  const snapshots = await readRhelAppstreamsSnapshots(RHEL_APPSTREAMS_SNAPSHOTS_PATH);
  const registry = await readJson<RegistryV2>("registry/distro.json");
  const input = {
    selection,
    baseline,
    snapshots,
    appstreams: sources.appstreams,
    retired: sources.retired,
    platforms: sources.platforms,
    registry,
    measuredAt: selection.capturedAt,
    replayIdentical: true,
  };
  const report = rhelAppstreamsCoverageReport(input);
  assert.deepEqual(report, await readJson(metricPath));
  assert.deepEqual(rhelAppstreamsCoverageReport(input), report, "a second replay changes no data");
  const measured = report as unknown as Record<string, unknown>;
  const coverage = measured.coverage as {
    numerator: number;
    denominator: number;
    unknowns: number;
    rate: number;
    growth: number;
    items: { key: string; nonmatchingVersion: string; claims: string[]; evidence: { url: string }[] }[];
  };
  assert.equal(coverage.denominator, 13);
  assert.equal(coverage.numerator, 11);
  assert.equal(coverage.unknowns, 2);
  assert.equal(coverage.growth, 11);
  assert.equal(coverage.rate, 11 / 13);
  assert.deepEqual(
    (measured.unresolvedRecords as { key: string; reason: string }[]).map(({ key, reason }) => [key, reason]),
    [
      [
        "rhel8/dotnet/8.0",
        "The .NET Application Stream ships multiple SDK and runtime RPMs; the lifecycle table names no single canonical package, so no package alias is applied.",
      ],
      [
        "rhel8/389-ds/1.4",
        "Dependent Application Stream: Red Hat supports it only as used by depending Application Streams and not standalone.",
      ],
    ],
  );
  assert.equal((measured.uniqueVerifiedFacts as { count: number }).count, 11);
  assert.equal((measured.uniqueVerifiedFacts as { baseline: number }).baseline, 0);
  assert.equal((measured.uniqueVerifiedFacts as { growth: number }).growth, 11);
  assert.deepEqual(measured.inventoryGrowth, {
    baselineClaims: 0,
    claims: ((registry.supportContext?.claims ?? []) as { id: string }[])
      .map(({ id }) => id)
      .filter((id) => id.startsWith("distro.redhat.appstream."))
      .sort(),
    addedClaims: ((registry.supportContext?.claims ?? []) as { id: string }[])
      .map(({ id }) => id)
      .filter((id) => id.startsWith("distro.redhat.appstream."))
      .sort(),
    verifiedFacts: 11,
  });
  assert.equal((measured.freshness as { stale: number }).stale, 0);
  assert.equal((measured.freshness as { days: number }).days, 0);
  assert.equal((measured.freshness as { sources: unknown[] }).sources.length, 3);
  assert.deepEqual(measured.precision, { checkedCases: 22, verifiedCases: 22, ratio: 1 });
  assert.deepEqual(measured.replay, { identicalOnRepeat: true });
  const evidence = measured.evidence as { key: string; claimId: string; url: string; accessedAt: string }[];
  assert.ok(evidence.length > 0);
  assert.ok(evidence.every(({ url }) => url.startsWith("https://")));
  assert.ok(evidence.every(({ accessedAt }) => /^\d{4}-\d{2}-\d{2}$/u.test(accessedAt)));
  assert.ok(
    evidence.some(({ key, url }) => key === "rhel10/postgresql/16" && url === rhelAppstreamsSources.lifecycle.url),
  );
  assert.ok(evidence.some(({ key, url }) => key === "rhel10/php/8.4" && isDocsRedHatUrl(url)));
  assert.equal(coverage.items.filter(({ claims }) => claims.length === 0).length, 2);
  assert.equal(coverage.items.filter(({ claims }) => claims.length > 0).length, 11);

  const directory = await mkdtemp(join(tmpdir(), "ebb-rhel-appstreams-cli-"));
  try {
    const out = join(directory, "report.json");
    execFileSync(process.execPath, [coverageScript, "--out", out], { cwd: process.cwd(), encoding: "utf8" });
    assert.equal(await readFile(out, "utf8"), await readFile(metricPath, "utf8"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("scheduled refresh updates changed Red Hat facts and returns no change for an identical replay", async () => {
  const sources = await replaySources();
  const baseline = await readRhelAppstreamsBaseline(RHEL_APPSTREAMS_BASELINE_PATH, sources.selection);
  const registryText = await readFile("registry/distro.json", "utf8");
  const input = {
    selection: sources.selection,
    baseline,
    registryText,
    recording: sources.recording,
    appstreamsBody: sources.appstreamsBody,
    retiredBody: sources.retiredBody,
    lifecycleBody: sources.lifecycleBody,
    appstreams: sources.appstreams,
    retired: sources.retired,
    platforms: sources.platforms,
  };
  assert.equal(await refreshRhelAppstreams(input), null);
  const changedBody = sources.appstreamsBody.replace(
    /(<td>PHP 8\.1<\/td>\s*<td data-order="2022-11">Nov 2022<\/td>\s*<td data-order=")2025-05(">)May 2025(<\/td>)/u,
    "$12025-06$2June 2025$3",
  );
  assert.notEqual(changedBody, sources.appstreamsBody);
  const changed = parseRhelAppstreamsPage(changedBody);
  const recording = {
    ...sources.recording,
    recordedAt: "2026-12-23",
    responses: sources.recording.responses.map((response) =>
      response.url === rhelAppstreamsSources.appstreams.url && response.accept === "text/html"
        ? { ...response, body: changedBody, sha256: sha256(changedBody) }
        : response,
    ),
  };
  const refreshed = await refreshRhelAppstreams({
    ...input,
    recording,
    appstreamsBody: changedBody,
    appstreams: changed,
  });
  assert.ok(refreshed);
  assert.equal(refreshed.selection.capturedAt, "2026-12-23");
  assert.equal(refreshed.baseline.selectionDigest, refreshed.selection.digest);
  assert.equal(refreshed.baseline.eligibleKeys.length, 13);
  assert.equal(
    refreshed.snapshots.lifecycle.rows.find(
      (row) => row.osMajor === "9" && row.module === "php" && row.stream === "8.1",
    )?.deadlineMonth,
    "2025-06",
  );
  const registry = JSON.parse(refreshed.registryText) as RegistryV2;
  const claims = registry.supportContext?.claims ?? [];
  assert.ok(claims.some(({ id }) => id.startsWith("distro.ubuntu.")));
  assert.match(
    claims.find(({ id }) => id === "distro.redhat.appstream.rhel9.php.8.1.supported")?.conditions?.join("\n") ?? "",
    /June 2025 \(2025-06-30/u,
  );
  const marker = '\n  "supportContext": ';
  assert.equal(
    refreshed.registryText.slice(0, refreshed.registryText.indexOf(marker)),
    registryText.slice(0, registryText.indexOf(marker)),
    "hand-formatted rules stay byte for byte",
  );
  const measured = refreshed.metric as unknown as {
    coverage: { numerator: number; denominator: number };
    freshness: { days: number };
    replay: { identicalOnRepeat: boolean };
  };
  assert.equal(measured.coverage.numerator, 11);
  assert.equal(measured.coverage.denominator, 13);
  assert.equal(measured.freshness.days, 0);
  assert.equal(measured.replay.identicalOnRepeat, true);
  const replayed = await runImporter(rhelAppstreamsImporter(refreshed.selection), replayContext(recording));
  assert.equal(refreshed.draftHash, sha256(`${JSON.stringify(replayed, null, 2)}\n`));
  const directory = await mkdtemp(join(tmpdir(), "ebb-rhel-appstreams-hash-"));
  try {
    const hashPath = join(directory, "expected-sha256.json");
    await writeFile(hashPath, '{"other":"old","rhel-appstreams":"old"}\n');
    await writeExpectedDraftHash("rhel-appstreams", refreshed.draftHash, hashPath);
    assert.equal(
      await readFile(hashPath, "utf8"),
      `{\n  "other": "old",\n  "rhel-appstreams": "${refreshed.draftHash}"\n}\n`,
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  assert.equal(
    await refreshRhelAppstreams({
      ...input,
      selection: refreshed.selection,
      baseline: refreshed.baseline,
      registryText: refreshed.registryText,
      recording,
      appstreamsBody: changedBody,
      appstreams: changed,
    }),
    null,
  );
});
