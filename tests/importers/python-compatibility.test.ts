import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { createCompatibilityReader, documentedSupport, requirementsOf, supports } from "../../src/compat.js";
import type { CompatibilityTable } from "../../src/compat.js";
import { execute } from "../../tools/importers/run.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import { importers } from "../../tools/importers/index.js";
import { manifestFreshness, importerManifest } from "../../tools/importers/manifest.js";
import { replayContext, readRecording } from "../../tools/importers/recording.js";
import {
  comparePythonCoverage,
  parseFlaskPythonSupport,
  parseNumpyPythonSupport,
  pythonCompatibilityCoverageReport,
  pythonCompatibilityImporter,
  readPythonCompatibilityBaseline,
} from "../../tools/importers/python-compatibility.js";
import {
  pythonCompatibilityEligibleKeys,
  readPythonCompatibilitySelection,
  validatePythonCompatibilitySelection,
} from "../../tools/importers/selection/python-compatibility.js";

const recordingPath = "tests/importers/recordings/python-compatibility/recording.json";
const metricPath = "metrics/coverage/python-compatibility.json";

const readJson = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const tables = async () =>
  (await Promise.all(
    ["runtime-support.compat.json", "runtime-support-declared.compat.json"].map((name) =>
      readJson<CompatibilityTable>(`registry/tables/${name}`),
    ),
  )) as [CompatibilityTable, CompatibilityTable];

function rowMap<T extends { subject: string; subjectVers: string; requires: readonly { vers: string }[] }>(
  rows: readonly T[],
) {
  return new Map(
    rows.map((row) => [`${row.subject}|${row.subjectVers}|${row.requires.map(({ vers }) => vers).join(",")}`, row]),
  );
}

test("the frozen selection pins eligible keys, cursor and digest for replay", async () => {
  const selection = await readPythonCompatibilitySelection();
  const baseline = await readPythonCompatibilityBaseline();
  assert.deepEqual(selection.cursor, { offset: 0, limit: 5, next: null });
  assert.deepEqual(
    selection.keys.map(({ name, purl }) => [name, purl]),
    [
      ["django", "pkg:pypi/django"],
      ["fastapi", "pkg:pypi/fastapi"],
      ["flask", "pkg:pypi/flask"],
      ["numpy", "pkg:pypi/numpy"],
      ["pandas", "pkg:pypi/pandas"],
    ],
  );
  assert.deepEqual(selection.runtimeLines, ["3.8", "3.9", "3.10", "3.11", "3.12", "3.13", "3.14", "3.15"]);
  assert.ok(selection.skippedScopes.some(({ scope }) => scope === "pkg:pypi/scipy"));
  assert.equal(selection.digest, baseline.selectionDigest);
  assert.deepEqual(pythonCompatibilityEligibleKeys(selection), baseline.eligibleKeys);
  assert.equal(baseline.coverageDenominator, 40);
  assert.equal(baseline.coverageNumerator, 16);
  assert.equal(baseline.coveredKeys.length, baseline.coverageNumerator);
  assert.throws(
    () => validatePythonCompatibilitySelection({ ...selection, digest: "0".repeat(64) }),
    /digest does not match/u,
  );

  const importer = pythonCompatibilityImporter(selection);
  const first = await execute(importer, { replay: recordingPath });
  const second = await execute(importer, { replay: recordingPath });
  assert.deepEqual(first, second);
  assert.equal(first.table.rows.length, 23);
  assert.ok(first.notes.some((note) => note.includes("pkg:pypi/pandas@3.1.2")));
  assert.ok(first.notes.some((note) => note.includes("pkg:pypi/numpy@2.6.0rc1")));
});

test("Django and Flask patch ranges preserve the micro-version policy and counterexample", async () => {
  const selection = await readPythonCompatibilitySelection();
  const { table } = await execute(pythonCompatibilityImporter(selection), { replay: recordingPath });
  const rows = rowMap(table.rows);
  const djangoBefore = rows.get("pkg:pypi/django|vers:pypi/>=5.2|<5.2.8|vers:pypi/>=3.10|<3.14") as
    | { note?: string; source: { accessedAt: string } }
    | undefined;
  const djangoAfter = rows.get("pkg:pypi/django|vers:pypi/>=5.2.8|<5.3|vers:pypi/>=3.10|<3.15") as
    | { note?: string; source: { accessedAt: string } }
    | undefined;
  assert.ok(djangoBefore);
  assert.ok(djangoAfter);
  assert.equal(djangoBefore.note, "Django officially supports the latest micro release of each listed Python line.");
  assert.equal(djangoBefore.source.accessedAt, "2026-12-22");
  assert.equal(djangoAfter.note, djangoBefore.note);
  assert.ok(
    rows.has("pkg:pypi/flask|vers:pypi/>=2.3|<3.0|vers:pypi/>=3.8|<3.16"),
    "Flask 2.3 keeps its pre-3.0 range and capped runtime header",
  );
  assert.ok(rows.has("pkg:pypi/flask|vers:pypi/>=3.1|<3.2|vers:pypi/>=3.9|<3.16"));

  // Fixed counterexample: a release with no Python statement yields no guessed range.
  const empty = parseFlaskPythonSupport("<h2>Version 9.9.0</h2><p>Released soon. Only bug fixes.</p>", "2026-12-22");
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.notes, ["Flask changes: no positive Python support ranges were parsed."]);
  const explicit = parseFlaskPythonSupport("<h2>Version 9.9.0</h2><p>Drop support for Python 3.12.</p>", "2026-12-22");
  assert.equal(explicit.rows[0]?.subjectVers, "vers:pypi/>=9.9|<9.10");
  assert.equal(explicit.rows[0]?.requires[0]?.vers, "vers:pypi/>=3.13|<3.16");
});

test("distribution metadata stays separate from positive vendor claims", async () => {
  const selection = await readPythonCompatibilitySelection();
  const { table } = await execute(pythonCompatibilityImporter(selection), { replay: recordingPath });
  const rows = rowMap(table.rows);
  assert.ok(rows.has("pkg:pypi/fastapi|vers:pypi/>=0.162.6|<0.169.0|vers:pypi/>=3.11|<3.16"));
  assert.ok(rows.has("pkg:pypi/numpy|vers:pypi/>=2.5.0|<2.6.0|vers:pypi/>=3.12|<3.15"));
  assert.ok(rows.has("pkg:pypi/pandas|vers:pypi/>=2.3.0|<3.0.0|vers:pypi/>=3.9|<3.13"));
  assert.ok(rows.has("pkg:pypi/pandas|vers:pypi/>=3.0.0|<3.1.0|vers:pypi/>=3.11|<3.16"));

  assert.equal(documentedSupport("pkg:pypi/django", "5.2.7", "pkg:generic/python", "3.14").status, "not-supported");
  assert.equal(documentedSupport("pkg:pypi/django", "5.2.8", "pkg:generic/python", "3.14").status, "supported");
  assert.equal(documentedSupport("pkg:pypi/django", "3.2.25", "pkg:generic/python", "3.14").status, "unknown");
  assert.equal(
    supports("pkg:pypi/django", "3.2.25", "pkg:generic/python", "3.14", { evidence: "declared" }).status,
    "supported",
  );
  // pandas 3.1.2 has Requires-Python metadata but no positive vendor support row for this wave.
  assert.equal(documentedSupport("pkg:pypi/pandas", "3.1.2", "pkg:generic/python", "3.12").status, "unknown");
  assert.equal(
    supports("pkg:pypi/pandas", "3.1.2", "pkg:generic/python", "3.12", { evidence: "declared" }).status,
    "supported",
  );
  assert.ok(
    requirementsOf("pkg:pypi/pandas", "3.1.2").some(
      ({ kind, requires }) => kind === "declared" && requires.some(({ vers }) => vers.startsWith("vers:pypi/>=3.11")),
    ),
  );
  assert.equal(documentedSupport("pkg:pypi/fastapi", "0.168.4", "pkg:generic/python", "4.0").status, "not-supported");
  const ambiguous = parseNumpyPythonSupport(
    "<p>Python 3.15 will be supported in a future release.</p>",
    "2.5.0",
    "2026-12-22",
  );
  assert.deepEqual(ambiguous.rows, []);
  assert.deepEqual(ambiguous.notes, ["NumPy 2.5.0: no positive supported Python range was stated."]);
});

test("conflicting bounds compare documented and declared coverage per Python line", async () => {
  const [documented, declared] = await tables();
  const matrix = comparePythonCoverage([documented, declared], "pkg:pypi/django", "5.2.7", [
    "3.10",
    "3.13",
    "3.14",
    "3.15",
    "3.15.0rc1",
    "4.0",
  ]);
  const byLine = new Map(matrix.map((entry) => [entry.runtimeVersion, entry]));
  assert.equal(byLine.get("3.10")?.state, "verified");
  assert.equal(byLine.get("3.10")?.documented.status, "supported");
  assert.equal(byLine.get("3.13")?.declared.status, "supported");
  assert.equal(byLine.get("3.14")?.documented.status, "not-supported");
  assert.equal(byLine.get("3.14")?.declared.status, "supported");
  assert.equal(byLine.get("3.14")?.state, "conflict");
  assert.equal(byLine.get("3.15")?.state, "conflict");
  assert.equal(byLine.get("3.15.0rc1")?.documented.status, "unknown");
  assert.match(byLine.get("3.15.0rc1")?.documented.reason ?? "", /prerelease/u);
  assert.equal(byLine.get("3.15.0rc1")?.state, "unresolved");
  assert.equal(byLine.get("4.0")?.documented.status, "not-supported");
  assert.equal(byLine.get("4.0")?.declared.status, "supported");

  const numpy = comparePythonCoverage([documented, declared], "pkg:pypi/numpy", "2.5.5", ["3.12", "3.14", "3.15"]);
  assert.deepEqual(
    numpy.map(({ runtimeVersion, documented: doc, declared: dec, conflict }) => ({
      runtimeVersion,
      doc: doc.status,
      dec: dec.status,
      conflict,
    })),
    [
      { runtimeVersion: "3.12", doc: "supported", dec: "supported", conflict: false },
      { runtimeVersion: "3.14", doc: "supported", dec: "supported", conflict: false },
      { runtimeVersion: "3.15", doc: "not-supported", dec: "supported", conflict: true },
    ],
  );
});

test("promotion replays idempotently and coverage metrics report unique verified growth", async () => {
  const selection = await readPythonCompatibilitySelection();
  const baseline = await readPythonCompatibilityBaseline();
  const [documented, declared] = await tables();
  const report = pythonCompatibilityCoverageReport({
    selection,
    baseline,
    documented,
    declared,
    measuredAt: "2026-12-22",
  });
  assert.deepEqual(report, await readJson(metricPath));
  assert.equal(report.coverage.denominator, 40);
  assert.equal(report.coverage.covered, 32);
  assert.equal(report.coverage.growth, 16);
  assert.ok(report.coverage.growth > 0);
  assert.equal(report.uniqueVerifiedFacts.baseline, 16);
  assert.equal(report.uniqueVerifiedFacts.growth, 16);
  assert.equal(report.unresolved.length, 8);
  assert.ok(report.unresolved.every(({ key, reason }) => key.startsWith("pkg:pypi/pandas@3.1.2|") && reason));
  assert.deepEqual(report.conflicts, [
    {
      key: "pkg:pypi/numpy@2.5.5|pkg:generic/python@3.15",
      documented: "not-supported",
      declared: "supported",
    },
  ]);
  assert.equal(report.freshness.stale, 0);
  assert.equal(report.prerelease.documentedUnknown, 5);
  assert.equal(report.precision.verified, 32);
  assert.ok(report.precision.rate > 0.9);

  // The scheduled importer is registered and its freshness target matches the committed map.
  const entry = importerManifest.find(({ id }) => id === "python-compatibility");
  assert.ok(entry);
  assert.equal(entry.schedule, "weekly");
  assert.equal(entry.requestCap, 16);
  assert.ok(importers.some(({ id }) => id === "python-compatibility"));
  assert.equal(manifestFreshness().maxAgeDays["python-compatibility"], 30);
  const freshness = await readJson<{ maxAgeDays: Record<string, number> }>("tools/importers/freshness.json");
  assert.equal(freshness.maxAgeDays["python-compatibility"], 30);

  // Registry rows produced by replay are present verbatim for the promoted documented subjects.
  const { table } = await execute(pythonCompatibilityImporter(selection), { replay: recordingPath });
  const registry = rowMap(documented.rows.filter(({ kind }) => kind === "documented"));
  const drafted = rowMap(table.rows.filter(({ subject }) => subject !== "pkg:pypi/django"));
  for (const [key, row] of drafted) assert.deepEqual(registry.get(key), row, key);
  const djangoBefore = rowMap(documented.rows).get("pkg:pypi/django|vers:pypi/>=5.2|<5.2.8|vers:pypi/>=3.10|<3.14");
  assert.ok(djangoBefore);
  assert.equal(
    createCompatibilityReader([documented]).supports("pkg:pypi/django", "5.2.8", "pkg:generic/python", "3.14", {
      evidence: "documented",
    }).status,
    "supported",
  );
});

test("checkpointed replay resumes complete pages and failed runs preserve the prior snapshot", async () => {
  const selection = await readPythonCompatibilitySelection();
  const importer = pythonCompatibilityImporter(selection);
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
  const directory = await mkdtemp(join(tmpdir(), "ebb-python-compatibility-"));
  try {
    const first = await scanCheckpoint(inner, directory, "python-compatibility", 3);
    await assert.rejects(importer.import(first), /request cap \(3\) reached/u);
    assert.equal(reads, 3);
    const resumed = await scanCheckpoint(
      { ...inner, now: new Date("2027-01-01T12:00:00Z") },
      directory,
      "python-compatibility",
      20,
    );
    const result = await importer.import(resumed);
    assert.equal(reads, 9);
    assert.deepEqual(result, full);
    assert.ok(result.table.rows.every(({ source }) => source.accessedAt === "2026-12-22"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  const before = await readFile("registry/tables/runtime-support.compat.json", "utf8");
  const failing = pythonCompatibilityImporter(selection);
  await assert.rejects(
    failing.import({
      now: new Date("2026-12-22T12:00:00Z"),
      async fetchText(url, fetchOptions) {
        if (new URL(url).hostname === "fastapi.tiangolo.com") throw new Error("GET fastapi failed: HTTP 503");
        return replay.fetchText(url, fetchOptions);
      },
    }),
    /HTTP 503/u,
  );
  assert.equal(await readFile("registry/tables/runtime-support.compat.json", "utf8"), before);

  const missing = pythonCompatibilityImporter(selection);
  const partial = await missing.import({
    now: new Date("2026-12-22T12:00:00Z"),
    async fetchText(url, options) {
      if (new URL(url).hostname === "fastapi.tiangolo.com") throw new Error("GET fastapi failed: HTTP 404");
      return replay.fetchText(url, options);
    },
  });
  assert.ok(partial.notes.some((note) => note.includes("FastAPI release notes: HTTP 404")));
  assert.ok(!partial.table.rows.some(({ subject }) => subject === "pkg:pypi/fastapi"));
});
