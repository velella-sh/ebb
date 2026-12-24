import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { versContains } from "../../src/vers.js";
import {
  aggregatePypiYankedSnapshot,
  comparePypiYankedSnapshots,
  pypiYankedCorrectionsSummary,
  pypiYankedCoverageReport,
  pypiYankedEligibleKeys,
  pypiYankedImporter,
  readPypiYankedBaseline,
  readPypiYankedSnapshots,
  replayPypiYankedSnapshots,
  snapshotPypiYankedProject,
  validatePypiYankedSnapshots,
  PYPI_YANKED_BASELINE_PATH,
  PYPI_YANKED_RECORDING_PATH,
  PYPI_YANKED_SNAPSHOTS_PATH,
} from "../../tools/importers/pypi-yanked.js";
import { isPypiYanked, parsePypiSimpleDocument, pypiYankMarker } from "../../tools/importers/pypi-http.js";
import { SIMPLE_JSON, simpleUrl } from "../../tools/importers/pypi.js";
import { PYPI_YANKED_COVERAGE } from "../../tools/coverage/pypi-yanked.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import { manifestFreshness, importerManifest } from "../../tools/importers/manifest.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import { readPypiYankedSelection, validatePypiYankedSelection } from "../../tools/importers/selection/pypi-yanked.js";

const recordingPath = PYPI_YANKED_RECORDING_PATH;
const metricPath = PYPI_YANKED_COVERAGE;
const coverageScript = "dist/tools/coverage/pypi-yanked.js";
const readJson = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

test("the frozen selection pins eligible keys, cursor, inputs and digest for replay", async () => {
  const selection = await readPypiYankedSelection();
  const baseline = await readPypiYankedBaseline(PYPI_YANKED_BASELINE_PATH, selection);
  assert.deepEqual(selection.cursor, { offset: 0, limit: 4, next: null });
  assert.deepEqual(
    selection.packages.map(({ name, purl }) => [name, purl]),
    [
      ["click", "pkg:pypi/click"],
      ["pip", "pkg:pypi/pip"],
      ["requests", "pkg:pypi/requests"],
      ["urllib3", "pkg:pypi/urllib3"],
    ],
  );
  assert.equal(selection.inputs.length, 4);
  assert.ok(
    selection.inputs.every(
      ({ url, accessedAt, sha256, pointer }) =>
        url.startsWith("https://pypi.org/simple/") &&
        accessedAt === "2026-12-22" &&
        /^[a-f0-9]{64}$/u.test(sha256) &&
        pointer === "/files",
    ),
  );
  assert.ok(selection.skippedScopes.length >= 3);
  assert.equal(selection.digest, baseline.selectionDigest);
  assert.equal(baseline.coverageDenominator, 10);
  assert.equal(baseline.coverageNumerator, 0);
  assert.equal(baseline.eligibleKeys.length, 10);
  assert.equal(baseline.coveredKeys.length, 0);
  assert.equal(baseline.uniqueFacts.count, 0);
  assert.throws(() => validatePypiYankedSelection({ ...selection, digest: "0".repeat(64) }), /digest does not match/u);
  assert.throws(
    () =>
      validatePypiYankedSelection({
        ...selection,
        packages: [...selection.packages, selection.packages[0]],
      }),
    /repeats|digest does not match/u,
  );

  const recording = await readRecording(recordingPath);
  for (const input of selection.inputs) {
    const response = recording.responses.find(({ url }) => url === input.url);
    assert.ok(response?.body, input.url);
    assert.equal(sha256(response.body), input.sha256, input.url);
  }
  const context = replayContext(recording);
  const snapshots = [];
  for (const entry of selection.packages) {
    const body = await context.fetchText(simpleUrl(entry.name), { accept: SIMPLE_JSON });
    snapshots.push(snapshotPypiYankedProject(entry.name, body, recording.recordedAt));
  }
  assert.deepEqual(pypiYankedEligibleKeys(snapshots), baseline.eligibleKeys);
  const importer = pypiYankedImporter(selection);
  const first = await execute(importer, { replay: recordingPath });
  const second = await execute(importer, { replay: recordingPath });
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.rules.map(({ id }) => id),
    [
      "python.package.click.yanked-8-2-2",
      "python.package.pip.yanked-20-0",
      "python.package.pip.yanked-20-3-2",
      "python.package.pip.yanked-21-2",
      "python.package.requests.yanked-2-32-0",
      "python.package.requests.yanked-2-32-1",
      "python.package.urllib3.yanked-1-25",
      "python.package.urllib3.yanked-1-25-1",
      "python.package.urllib3.yanked-2-0-0",
      "python.package.urllib3.yanked-2-0-1",
    ],
  );
  const requests = first.rules.find(({ id }) => id === "python.package.requests.yanked-2-32-0")!;
  assert.equal(requests.event, "removed");
  assert.equal(requests.vers, "vers:pypi/2.32.0");
  assert.match(String(requests.summary), /CVE-2024-35195 mitigation/u);
  assert.deepEqual(
    requests.sources.map(({ url }) => url),
    ["https://pypi.org/simple/requests/", "https://packaging.python.org/en/latest/specifications/file-yanking/"],
  );
  assert.equal(requests["x-pypi"] as unknown, undefined);
  const pip = first.rules.find(({ id }) => id === "python.package.pip.yanked-20-0")!;
  assert.match(String(pip.summary), /without giving a reason/u);
});

test("checkpointed replay resumes complete pages with the original date and preserves the prior snapshot", async () => {
  const selection = await readPypiYankedSelection();
  const importer = pypiYankedImporter(selection);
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
  const directory = await mkdtemp(join(tmpdir(), "ebb-pypi-yanked-"));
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
    assert.equal(reads, 4);
    assert.deepEqual(result, full);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  const snapshot = snapshotPypiYankedProject("requests", "{}", "2026-12-22");
  assert.equal(snapshot.inventoryComplete, false);
  const before = JSON.stringify(snapshot);
  await assert.rejects(
    importer.import({
      now: new Date("2026-12-22T12:00:00Z"),
      async fetchText(url) {
        if (url.endsWith("/urllib3/")) throw new Error("GET urllib3 failed: HTTP 503");
        return replay.fetchText(url, { accept: SIMPLE_JSON });
      },
    }),
    /HTTP 503/u,
  );
  assert.equal(JSON.stringify(snapshot), before);
});

test("flag parsing distinguishes an empty HTML reason from a missing attribute and JSON false", () => {
  assert.deepEqual(pypiYankMarker({ yanked: false }), { kind: "false" });
  assert.deepEqual(pypiYankMarker({}), { kind: "missing" });
  assert.deepEqual(pypiYankMarker({ yanked: true }), { kind: "true" });
  assert.deepEqual(pypiYankMarker({ yanked: "" }), { kind: "empty", reason: "" });
  assert.deepEqual(pypiYankMarker({ yanked: "Broken" }), { kind: "reason", reason: "Broken" });
  assert.equal(isPypiYanked(pypiYankMarker({ yanked: false })), false);
  assert.equal(isPypiYanked(pypiYankMarker({})), false);
  assert.equal(isPypiYanked(pypiYankMarker({ yanked: true })), true);
  assert.equal(isPypiYanked(pypiYankMarker({ yanked: "" })), true);

  const digest = "a".repeat(64);
  const html = `
    <a href="https://files.pythonhosted.org/packages/demo-1.0-py3-none-any.whl#sha256=${digest}" data-yanked="">demo-1.0-py3-none-any.whl</a>
    <a href="https://files.pythonhosted.org/packages/demo-1.0.tar.gz#sha256=${"b".repeat(64)}">demo-1.0.tar.gz</a>
    <a href="https://files.pythonhosted.org/packages/demo-0.9.tar.gz#sha256=${"c".repeat(64)}" data-yanked="Broken release">demo-0.9.tar.gz</a>
  `;
  const parsed = parsePypiSimpleDocument(html);
  const files = parsed.files as Record<string, unknown>[];
  assert.equal(files.length, 3);
  assert.equal(pypiYankMarker(files[0]).kind, "empty");
  assert.equal(isPypiYanked(pypiYankMarker(files[0])), true);
  assert.equal(pypiYankMarker(files[1]).kind, "missing");
  assert.equal(isPypiYanked(pypiYankMarker(files[1])), false);
  assert.equal(pypiYankMarker(files[2]).kind, "reason");
  assert.equal(isPypiYanked(pypiYankMarker(files[2])), true);

  const snapshot = snapshotPypiYankedProject("demo", html, "2026-12-22");
  assert.equal(snapshot.inventoryComplete, true);
  const releases = aggregatePypiYankedSnapshot(snapshot);
  assert.equal(releases.find(({ version }) => version === "1.0")?.state, "mixed");
  assert.equal(releases.find(({ version }) => version === "0.9")?.state, "complete");
  assert.deepEqual(releases.find(({ version }) => version === "0.9")?.reasons, ["Broken release"]);
});

test("a mixed withdrawal is not promoted and incomplete inventories stay unresolved", async () => {
  const digest = "a".repeat(64);
  let body = "";
  const context = {
    now: new Date("2026-12-22T12:00:00Z"),
    async fetchText() {
      return body;
    },
  };
  const selection = {
    schemaVersion: "ebb.pypi-yanked.selection.v1" as const,
    selectionQuery: "fixture",
    cursor: { offset: 0, limit: 1, next: null },
    capturedAt: "2026-12-22",
    packages: [{ name: "demo", purl: "pkg:pypi/demo" }],
    inputs: [{ url: simpleUrl("demo"), accessedAt: "2026-12-22", sha256: digest, pointer: "/files" }],
    skippedScopes: [],
    digest,
  };
  body = JSON.stringify({
    name: "demo",
    files: [
      { filename: "demo-1.0-py3-none-any.whl", hashes: { sha256: digest }, yanked: "Broken wheel" },
      { filename: "demo-1.0.tar.gz", hashes: { sha256: "b".repeat(64) }, yanked: false },
    ],
  });
  const partial = await runImporter(pypiYankedImporter(selection), context);
  assert.equal(partial.rules.length, 0);
  assert.ok(partial.notes.some((note) => note.includes("partial withdrawal")));
  const partialSnapshot = snapshotPypiYankedProject("demo", body, "2026-12-22");
  assert.equal(aggregatePypiYankedSnapshot(partialSnapshot)[0]?.state, "mixed");
  assert.equal(pypiYankedEligibleKeys([partialSnapshot])[0], "pkg:pypi/demo@1.0");

  body = JSON.stringify({
    name: "demo",
    files: [
      { filename: "demo-1.0-py3-none-any.whl", hashes: { sha256: digest }, yanked: "Broken wheel" },
      { filename: "demo-1.0.tar.gz", yanked: false },
    ],
  });
  const incomplete = await runImporter(pypiYankedImporter(selection), context);
  assert.equal(incomplete.rules.length, 0);
  assert.ok(incomplete.notes.some((note) => note.includes("incomplete file inventory")));
  const incompleteSnapshot = snapshotPypiYankedProject("demo", body, "2026-12-22");
  assert.equal(aggregatePypiYankedSnapshot(incompleteSnapshot)[0]?.state, "incomplete");
});

test("replaying restorations preserves earlier snapshots and reports corrections", async () => {
  const file = await readPypiYankedSnapshots(PYPI_YANKED_SNAPSHOTS_PATH);
  const original = JSON.stringify(file);
  const replayed = replayPypiYankedSnapshots(file.snapshots);
  assert.equal(JSON.stringify(file), original, "replay must not rewrite the input snapshots");
  assert.deepEqual(replayed[0]?.corrections, { withdrawn: [], reinstated: [], changed: [], unchanged: [] });
  assert.equal(aggregatePypiYankedSnapshot(replayed[0]!.snapshot)[0]?.state, "mixed");
  assert.equal(replayed[1]?.corrections.reinstated.length, 1);
  assert.equal(replayed[1]?.corrections.reinstated[0]?.filename, "requests-9.9.0-py3-none-any.whl");
  assert.equal(aggregatePypiYankedSnapshot(replayed[1]!.snapshot)[0]?.state, "absent");
  assert.equal(replayed[2]?.corrections.withdrawn.length, 2);
  assert.equal(aggregatePypiYankedSnapshot(replayed[2]!.snapshot)[0]?.state, "complete");
  assert.equal(replayed[3]?.corrections.reinstated.length, 2);
  assert.equal(aggregatePypiYankedSnapshot(replayed[3]!.snapshot)[0]?.state, "absent");
  assert.equal(JSON.stringify(replayed[0]!.snapshot), JSON.stringify(file.snapshots[0]));
  const identical = comparePypiYankedSnapshots(file.snapshots[0]!, file.snapshots[0]!);
  assert.deepEqual(identical.withdrawn, []);
  assert.deepEqual(identical.reinstated, []);
  assert.deepEqual(identical.changed, []);
  assert.deepEqual(pypiYankedCorrectionsSummary(file), {
    snapshots: 4,
    withdrawn: 2,
    reinstated: 3,
    changed: 0,
    unchanged: 1,
  });
  assert.throws(() => validatePypiYankedSnapshots({ ...file, project: "" }), /project is required/u);
});

test("a yanked artifact missing from the next inventory is not reinstated", async () => {
  const file = await readPypiYankedSnapshots(PYPI_YANKED_SNAPSHOTS_PATH);
  const previous = file.snapshots[0]!;
  const current = { ...previous, files: previous.files.filter(({ yank }) => !isPypiYanked(yank)) };
  const corrections = comparePypiYankedSnapshots(previous, current);
  assert.equal(corrections.reinstated.length, 0);
  assert.equal(corrections.unchanged.length, 1);
});

test("coverage shows new unique facts, unresolved records, freshness and precision with idempotent replay", async () => {
  const selection = await readPypiYankedSelection();
  const baseline = await readPypiYankedBaseline(PYPI_YANKED_BASELINE_PATH, selection);
  const snapshotsFile = await readPypiYankedSnapshots(PYPI_YANKED_SNAPSHOTS_PATH);
  const recording = await readRecording(recordingPath);
  const context = replayContext(recording);
  const snapshots = [];
  for (const entry of selection.packages) {
    const body = await context.fetchText(simpleUrl(entry.name), { accept: SIMPLE_JSON });
    snapshots.push(snapshotPypiYankedProject(entry.name, body, recording.recordedAt));
  }
  const [registry, cases] = await Promise.all([
    readJson<{ rules: [] }>("tests/importers/recordings/pypi-yanked/registry.json"),
    readJson<{ cases: { purl: string; version: string; rules: string[] }[] }>(
      "tests/importers/recordings/pypi-yanked/cases.json",
    ),
  ]);
  const report = pypiYankedCoverageReport({
    selection,
    baseline,
    snapshots,
    registry,
    cases: cases.cases,
    measuredAt: selection.capturedAt,
    corrections: pypiYankedCorrectionsSummary(snapshotsFile),
    replayIdentical: true,
  });
  assert.deepEqual(report, await readJson(metricPath));
  const measured = report as unknown as Record<string, unknown>;
  assert.deepEqual(
    pypiYankedCoverageReport({
      selection,
      baseline,
      snapshots,
      registry,
      cases: cases.cases,
      measuredAt: selection.capturedAt,
      corrections: pypiYankedCorrectionsSummary(snapshotsFile),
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
  assert.equal(coverage.denominator, 10);
  assert.equal(coverage.numerator, 9);
  assert.equal(coverage.unknowns, 1);
  assert.equal(coverage.growth, 9);
  assert.equal(coverage.rate, 0.9);
  assert.deepEqual(
    (measured.unresolvedRecords as { key: string; reason: string }[]).map(({ key, reason }) => [key, reason]),
    [["pkg:pypi/urllib3@2.0.1", "no promoted rule matches the yanked release"]],
  );
  assert.equal((measured.uniqueVerifiedFacts as { count: number }).count, 9);
  assert.equal((measured.uniqueVerifiedFacts as { baseline: number }).baseline, 0);
  assert.equal((measured.uniqueVerifiedFacts as { growth: number }).growth, 9);
  assert.equal((measured.inventoryGrowth as { addedRules: string[] }).addedRules.length, 9);
  assert.equal((measured.freshness as { stale: number }).stale, 0);
  assert.equal((measured.precision as { ratio: number }).ratio, 1);
  assert.ok((measured.precision as { checkedCases: number }).checkedCases > 0);
  assert.equal((measured.replay as { identicalOnRepeat: boolean }).identicalOnRepeat, true);
  assert.deepEqual(measured.corrections, {
    snapshots: 4,
    withdrawn: 2,
    reinstated: 3,
    changed: 0,
    unchanged: 1,
  });
  const evidence = measured.evidence as {
    url: string;
    archiveUrl?: string;
    ruleId: string;
    files: { filename: string; sha256: string; pointer: string }[];
  }[];
  assert.ok(evidence.length > 0);
  assert.ok(evidence.every(({ url }) => url.startsWith("https://")));
  assert.ok(
    evidence.some(({ url, ruleId }) => url === "https://pypi.org/simple/requests/" && ruleId.includes("requests")),
  );
  assert.ok(
    evidence.some(
      ({ archiveUrl, ruleId }) =>
        ruleId === "python.package.requests.yanked-2-32-0" &&
        archiveUrl?.startsWith("https://raw.githubusercontent.com/velella-sh/ebb/"),
    ),
  );

  const rules = registry.rules as {
    id: string;
    purl: string;
    event: string;
    vers: string;
    provenance?: { importer?: string; reviewer?: string; checks?: { check: string; result: string }[] };
  }[];
  const requestsRule = rules.find(({ id }) => id === "python.package.requests.yanked-2-32-0")!;
  assert.equal(versContains(requestsRule.vers, "2.32.0"), true);
  assert.equal(versContains(requestsRule.vers, "2.32.2"), false);
  assert.equal(requestsRule.event, "removed");
  assert.equal(requestsRule.provenance?.importer, "pypi-yanked");
  assert.equal(requestsRule.provenance?.reviewer, "ebb-gates@38");
  assert.ok(requestsRule.provenance?.checks?.every(({ result }) => result === "pass"));
  assert.ok(
    rules.some(({ id, event }) => id === "python.package.urllib3.end-of-support-1.26" && event === "end-of-support"),
  );
  assert.equal(
    rules.some(({ id }) => id === "python.package.urllib3.yanked-2-0-1"),
    false,
  );
  assert.ok(
    cases.cases.some(
      (item) =>
        item.purl === "pkg:pypi/requests" &&
        item.version === "2.32.0" &&
        item.rules.includes("python.package.requests.yanked-2-32-0"),
    ),
  );
  assert.ok(
    cases.cases.some(
      (item) => item.purl === "pkg:pypi/requests" && item.version === "2.32.2" && item.rules.length === 0,
    ),
  );

  const entry = importerManifest.find(({ id }) => id === "pypi-yanked");
  assert.ok(entry);
  assert.equal(entry.schedule, "weekly");
  assert.equal(entry.requestCap, 4);
  assert.equal(manifestFreshness().maxAgeDays["pypi-yanked"], 30);
  const freshness = await readJson<{ maxAgeDays: Record<string, number> }>("tools/importers/freshness.json");
  assert.equal(freshness.maxAgeDays["pypi-yanked"], 30);
});

test("coverage CLI writes the checked-in report", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-pypi-yanked-cli-"));
  try {
    const out = join(directory, "report.json");
    execFileSync(process.execPath, [coverageScript, "--out", out], { cwd: process.cwd(), encoding: "utf8" });
    assert.equal(await readFile(out, "utf8"), await readFile(metricPath, "utf8"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
