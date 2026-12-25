import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { versContains } from "../../src/vers.js";
import {
  buildExpectedLibraries,
  cohortLibraryIds,
  formatLineRecallText,
  GAP_REASONS,
  lineVersFor,
  loadExpectedLibraries,
  loadLibraryCohort,
  loadLineRecallRules,
  loadLineRecallWeeks,
  loadPublicationHistory,
  measureLineRecall,
  writeExpectedLibraries,
  type ExpectedLibrary,
  type LibraryCohort,
} from "../../tools/coverage/line-recall.js";
import { rule } from "./fixture.js";

test("the library cohort and expected lists reproduce from registry publication data", async () => {
  const [cohort, history, libraries] = await Promise.all([
    loadLibraryCohort(),
    loadPublicationHistory(),
    loadExpectedLibraries(),
  ]);
  assert.equal(cohort.source, "registry/tables/release-history.json");
  assert.deepEqual(cohort.libraries, cohortLibraryIds(history, cohort.identityTypes));
  assert.deepEqual(libraries, buildExpectedLibraries(history, cohort));
  assert.deepEqual(
    libraries.map((library) => library.library),
    [...cohort.libraries].sort(),
  );
  for (const library of libraries) {
    assert.ok(library.lines.length > 0, library.library);
    for (const line of library.lines) {
      assert.ok(versContains(line.lineVers, line.sampleVersion), `${library.library}/${line.id}`);
    }
  }
});

test("writeExpectedLibraries reproduces the committed library lists", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ebb-library-expected-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const [cohort, history] = await Promise.all([loadLibraryCohort(), loadPublicationHistory()]);
  const libraries = buildExpectedLibraries(history, cohort);
  await writeExpectedLibraries(libraries, root);
  for (const library of libraries) {
    const name = `${library.library}.json`;
    assert.equal(
      await readFile(join(root, "tools/coverage/expected/libraries", name), "utf8"),
      await readFile(join("tools/coverage/expected/libraries", name), "utf8"),
      name,
    );
  }
  assert.deepEqual(await loadExpectedLibraries(root), libraries);
});

test("lineVersFor builds package-registry line ranges", () => {
  assert.equal(lineVersFor("npm", "22.x"), "vers:npm/>=22.0.0|<23.0.0-0");
  assert.equal(lineVersFor("npm", "0.85"), "vers:npm/>=0.85.0|<0.86.0-0");
  assert.equal(lineVersFor("pypi", "1.10"), "vers:pypi/>=1.10|<1.11.dev0");
  assert.equal(lineVersFor("maven", "3.5"), "vers:maven/>=3.5.0|<3.6.0-alpha");
  assert.equal(lineVersFor("gem", "6.0"), "vers:gem/>=6.0.0|<6.1.0.a");
  assert.equal(lineVersFor("composer", "10.0"), "vers:composer/>=10.0.0|<10.1.0-0");
  assert.equal(lineVersFor("nuget", "3.5"), "vers:nuget/>=3.5.0|<3.6.0-0");
  assert.throws(() => lineVersFor("docker", "1.0"), /Unsupported library ecosystem/u);
  assert.throws(() => lineVersFor("npm", "next"), /Unsupported release line/u);
});

test("measureLineRecall counts covered lines and classifies missing lines", () => {
  const cohort: LibraryCohort = {
    schemaVersion: "ebb.library-cohort.v1",
    reviewedAt: "2026-12-25",
    source: "fixture",
    identityTypes: ["npm"],
    libraries: ["demo"],
    gaps: {
      demo: {
        reason: "not-yet-imported",
        lines: { "2.x": "no-official-policy" },
      },
    },
  };
  const library: ExpectedLibrary = {
    schemaVersion: "ebb.library-lines.v1",
    library: "demo",
    purl: "pkg:npm/demo",
    purls: ["pkg:npm/demo", "pkg:docker/library/demo"],
    ecosystem: "npm",
    reviewedAt: "2026-12-25",
    sources: [{ title: "fixture", url: "https://example.com/demo", accessedAt: "2026-12-25" }],
    lines: [
      { id: "1.x", sampleVersion: "1.5.0", lineVers: "vers:npm/>=1.0.0|<2.0.0-0" },
      { id: "2.x", sampleVersion: "2.1.0", lineVers: "vers:npm/>=2.0.0|<3.0.0-0" },
      { id: "3.x", sampleVersion: "3.0.0", lineVers: "vers:npm/>=3.0.0|<4.0.0-0" },
      { id: "4.x", sampleVersion: "4.2.0", lineVers: "vers:npm/>=4.0.0|<5.0.0-0" },
      { id: "5.x", sampleVersion: "5.0.0", lineVers: "vers:npm/>=5.0.0|<6.0.0-0" },
    ],
  };
  const rules = [
    rule("line-1", { ecosystem: "npm", purl: "pkg:npm/demo", vers: "vers:npm/>=1.0.0-0|<2.0.0-0" }),
    rule("exact-3", { ecosystem: "npm", purl: "pkg:npm/demo", vers: "vers:npm/3.0.0" }),
    rule("image-4", { ecosystem: "container", purl: "pkg:docker/library/demo", vers: "vers:semver/>=4.0.0|<5.0.0" }),
    rule("partial-5", { ecosystem: "npm", purl: "pkg:npm/demo", vers: "vers:npm/>=5.0.0|<5.5.0" }),
  ];
  const report = measureLineRecall([library], cohort, rules, "2026-12-25", "a".repeat(40));
  assert.equal(report.asOf, "2026-12-25");
  assert.equal(report.week, "2026-12-21");
  assert.equal(report.commit, "a".repeat(40));
  assert.deepEqual(report.cohort, { libraries: 1, lines: 5 });
  assert.equal(report.covered, 2);
  assert.equal(report.gaps, 3);
  assert.equal(report.recall, 2 / 5);
  assert.deepEqual(report.byReason, {
    "no-official-policy": 1,
    "unclear-source": 0,
    "not-yet-imported": 2,
  });
  assert.deepEqual(
    report.items.map(({ line, reason }) => [line, reason]),
    [
      ["2.x", "no-official-policy"],
      ["3.x", "not-yet-imported"],
      ["5.x", "not-yet-imported"],
    ],
  );
  assert.match(formatLineRecallText(report), /2 of 5 lines covered \(40\.0%\); 3 gaps/u);

  const missing: LibraryCohort = { ...cohort, gaps: {} };
  assert.throws(
    () => measureLineRecall([library], missing, rules, "2026-12-25", "a".repeat(40)),
    /Missing gap reason/u,
  );
});

test("the committed line recall history lists every gap with one recorded reason", async () => {
  const weeks = await loadLineRecallWeeks("metrics/coverage/line-recall");
  assert.ok(weeks.length > 0);
  assert.ok(weeks.some((report) => report.week === "2026-12-21"));
  let gaps = 0;
  for (const report of weeks) {
    gaps += report.items.length;
    for (const item of report.items) {
      assert.ok((GAP_REASONS as readonly string[]).includes(item.reason), `${item.library}/${item.line}`);
    }
    assert.match(formatLineRecallText(report), /Line recall/u);
  }
  assert.ok(gaps > 0);
});

test("the line recall CLI writes the weekly metric and validates arguments", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-line-recall-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const script = "dist/tools/coverage/line-recall.js";
  const ok = spawnSync(process.execPath, [
    script,
    "--as-of",
    "2026-12-25",
    "--checkout",
    "a".repeat(40),
    "--out",
    directory,
  ]);
  assert.equal(ok.status, 0, ok.stdout.toString() + ok.stderr.toString());
  const weeks = await loadLineRecallWeeks(directory);
  assert.equal(weeks.length, 1);
  assert.equal(weeks[0]?.week, "2026-12-21");
  assert.equal(weeks[0]?.gaps, weeks[0]?.items.length);

  const bad = spawnSync(process.execPath, [script, "--as-of", "not-a-day"]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr.toString(), /Expected --as-of/u);
});

test("invalid line recall history is rejected", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-line-recall-bad-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "2026-12-21.json");
  const snapshot = {
    schemaVersion: "ebb.metrics.v1",
    measuredAt: "2026-12-25",
    commit: "a".repeat(40),
    checkout: "b".repeat(40),
    asOf: "2026-12-25",
    week: "2026-12-21",
    cohort: { libraries: 1, lines: 1 },
    covered: 0,
    gaps: 1,
    recall: 0,
    byReason: { "no-official-policy": 1, "unclear-source": 0, "not-yet-imported": 0 },
    items: [
      { library: "demo", purl: "pkg:npm/demo", line: "1.x", sampleVersion: "1.0.0", reason: "no-official-policy" },
    ],
  };
  await writeFile(
    file,
    JSON.stringify({
      ...snapshot,
      items: [{ library: "demo", purl: "pkg:npm/demo", line: "1.x", sampleVersion: "1.0.0", reason: "wrong" }],
    }),
  );
  await assert.rejects(loadLineRecallWeeks(directory), /Invalid line recall gap/u);
  await writeFile(file, JSON.stringify({ ...snapshot, checkout: "not-a-commit" }));
  await assert.rejects(loadLineRecallWeeks(directory), /Invalid line recall metric/u);
});

test("the live measurement has one outcome for every expected library line", async () => {
  const [cohort, libraries, rules] = await Promise.all([
    loadLibraryCohort(),
    loadExpectedLibraries(),
    loadLineRecallRules(),
  ]);
  const report = measureLineRecall(libraries, cohort, rules, "2026-12-25", "a".repeat(40));
  assert.equal(report.cohort.libraries, cohort.libraries.length);
  const expected = new Map(
    libraries.flatMap((library) =>
      library.lines.map((line) => [`${library.library}/${line.id}`, { library, line }] as const),
    ),
  );
  assert.equal(report.cohort.lines, expected.size);
  assert.equal(report.covered + report.gaps, expected.size);
  assert.equal(report.items.length, report.gaps);
  for (const item of report.items) {
    const entry = expected.get(`${item.library}/${item.line}`);
    assert.ok(entry, `${item.library}/${item.line}`);
    assert.equal(item.purl, entry.library.purl);
    assert.equal(item.sampleVersion, entry.line.sampleVersion);
    assert.ok((GAP_REASONS as readonly string[]).includes(item.reason));
  }
  assert.equal(report.covered, expected.size - report.items.length);
  assert.ok(report.covered > 0 && report.gaps > 0);
});
