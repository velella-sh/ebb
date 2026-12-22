import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCompatibilityReader, type CompatibilityTable } from "../../src/compat.js";
import {
  javascriptCompatibilityImporter,
  parseAngularVersions,
  parseNextDocumentation,
  parseNextManifests,
} from "../../tools/importers/javascript-compatibility.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { execute } from "../../tools/importers/run.js";
import {
  eligibleKeys,
  JAVASCRIPT_COMPATIBILITY_SELECTION,
  readJavascriptCompatibilitySelection,
  rowKey,
  validateJavascriptCompatibilitySelection,
} from "../../tools/importers/selection/javascript-compatibility.js";

const recordingPath = "tests/importers/recordings/javascript-compatibility/fixture.json";
const metricPath = "metrics/coverage/javascript-compatibility.json";

async function replayTable() {
  return execute(javascriptCompatibilityImporter(), { replay: recordingPath });
}

test("frozen selection baseline and resumed replay produce identical eligible keys and denominator", async () => {
  const selection = await readJavascriptCompatibilitySelection();
  validateJavascriptCompatibilitySelection(selection);
  const prior = JSON.parse(await readFile("registry/tables/runtime-support.compat.json", "utf8")) as CompatibilityTable;
  const baselineRows = prior.rows.filter(
    (row) => row.kind === "documented" && (row.subject === "pkg:npm/%40angular/core" || row.subject === "pkg:npm/next"),
  );
  assert.deepEqual(selection.baseline.eligibleKeys, eligibleKeys(baselineRows));
  assert.equal(selection.baseline.coverageDenominator, 12);
  assert.equal(
    selection.baseline.digest,
    createHash("sha256")
      .update(`${selection.baseline.eligibleKeys.join("\n")}\n`)
      .digest("hex"),
  );
  assert.equal(selection.inputs.length, 6);
  assert.ok(selection.inputs.every(({ sha256 }) => /^[a-f0-9]{64}$/u.test(sha256)));
  assert.equal(selection.cursor.resumeAfterPage, null);
  assert.ok(selection.skippedScopes.length >= 5);

  const full = await replayTable();
  assert.equal(full.table.rows.length, 30);
  assert.deepEqual(full.notes, []);
  const recording = await readRecording(recordingPath);
  const directory = await mkdtemp(join(tmpdir(), "ebb-javascript-compatibility-"));
  try {
    let paused = false;
    try {
      const first = await scanCheckpoint(replayContext(recording), directory, "selection-pin", 2);
      await javascriptCompatibilityImporter().import(first);
    } catch (error) {
      paused = /request cap/u.test((error as Error).message);
      assert.equal(paused, true);
    }
    assert.equal(paused, true);
    const resumed = await scanCheckpoint(replayContext(recording), directory, "selection-pin", 10);
    const second = await javascriptCompatibilityImporter().import(resumed);
    assert.deepEqual(second.table, full.table);
    assert.deepEqual(await replayTable(), full);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Angular rows conserve Node, TypeScript and RxJS as one disjoint alternative", async () => {
  const { table } = await replayTable();
  const reader = createCompatibilityReader([table]);
  const angular = table.rows.filter(({ subject }) => subject === "pkg:npm/%40angular/core");
  assert.equal(angular.length, 16);
  assert.ok(angular.every((row) => row.kind === "documented" && row.requires.length === 3));
  assert.ok(
    angular.every(
      (row) =>
        !table.rows.some(
          (other) => other !== row && other.subject === row.subject && other.subjectVers === row.subjectVers,
        ),
    ),
  );
  const [row] = reader.requirementsOf("pkg:npm/%40angular/core", "20.2.5");
  assert.ok(row);
  assert.deepEqual(
    row.requires.map(({ purl }) => purl),
    ["pkg:generic/nodejs", "pkg:npm/typescript", "pkg:npm/rxjs"],
  );
  const ask = (
    version: string,
    node: string,
    typescript: string,
    rxjs: string,
    evidence: "all" | "documented" = "documented",
  ) =>
    reader.supports({
      subject: "pkg:npm/%40angular/core",
      version,
      evidence,
      runtimes: [
        { purl: "pkg:generic/nodejs", version: node },
        { purl: "pkg:npm/typescript", version: typescript },
        { purl: "pkg:npm/rxjs", version: rxjs },
      ],
    });
  assert.equal(ask("20.2.5", "22.12.0", "5.8.1", "7.8.1").status, "supported");
  // A pair valid for Angular 19.2 cannot complete a bundle with Angular 20.2's Node range.
  assert.equal(ask("20.2.5", "18.19.1", "5.8.1", "7.8.1").status, "not-supported");
  assert.equal(ask("20.2.5", "22.12.0", "5.5.1", "7.8.1").status, "not-supported");
  assert.equal(ask("20.2.5", "22.12.0", "5.8.1", "8.0.0").status, "not-supported");
  assert.equal(ask("20.4.0", "22.12.0", "5.8.1", "7.8.1").status, "unknown");
  assert.equal(ask("20.2.5", "20.19.0", "5.8.1", "6.6.7").status, "supported");
  const prerelease = ask("20.2.5", "22.12.0", "5.8.1", "7.8.1-rc.1");
  assert.notEqual(prerelease.status, "supported");
  const empty = parseAngularVersions("<table><tr><th>Angular</th></tr></table>", "2026-12-22");
  assert.deepEqual(empty, []);
  assert.ok(
    parseAngularVersions(
      "<table><tr><th>Angular</th><th>Node.js</th><th>TypeScript</th><th>RxJS</th></tr><tr><td>22.x.x</td><td>^22.22.3 || ^24.15.0 || ^26.0.0</td><td>>=6.0.0 <6.1.0</td><td>^6.5.3 || ^7.4.0</td></tr></table>",
      "2026-12-22",
    ).length === 1,
  );
});

test("Next.js documentation and manifests stay release-scoped with separate minima", async () => {
  const { table } = await replayTable();
  const reader = createCompatibilityReader([table]);
  const documented = table.rows.filter(({ subject, kind }) => subject === "pkg:npm/next" && kind === "documented");
  const declared = table.rows.filter(({ subject, kind }) => subject === "pkg:npm/next" && kind === "declared");
  assert.equal(documented.length, 4);
  assert.equal(declared.length, 10);
  const next15 = documented.find(({ subjectVers }) => subjectVers === "vers:npm/>=15.0.0|<16.0.0");
  const next16 = documented.find(({ subjectVers }) => subjectVers === "vers:npm/>=16.0.0|<17.0.0");
  assert.ok(next15 && next16);
  assert.deepEqual(
    next15.requires.map(({ purl }) => purl),
    ["pkg:generic/nodejs", "pkg:npm/typescript"],
  );
  assert.deepEqual(
    next16.requires.map(({ purl }) => purl),
    ["pkg:generic/nodejs", "pkg:npm/typescript"],
  );
  assert.match(next15.source.url, /\/docs\/15\//u);
  assert.match(next16.source.url, /version-16/u);
  const next14Declared = declared.find(({ subjectVers }) =>
    subjectVers.slice("vers:npm/".length).split("|").includes("14.2.35"),
  );
  assert.ok(next14Declared);
  assert.deepEqual(
    next14Declared.requires.map(({ purl }) => purl),
    ["pkg:generic/nodejs", "pkg:npm/react", "pkg:npm/react-dom"],
  );
  assert.equal(
    reader.supports({
      subject: "pkg:npm/next",
      version: "15.2.0",
      evidence: "documented",
      runtimes: [
        { purl: "pkg:generic/nodejs", version: "18.18.0" },
        { purl: "pkg:npm/typescript", version: "4.5.2" },
      ],
    }).status,
    "supported",
  );
  assert.equal(
    reader.supports({
      subject: "pkg:npm/next",
      version: "15.2.0",
      evidence: "documented",
      runtimes: [
        { purl: "pkg:generic/nodejs", version: "18.17.0" },
        { purl: "pkg:npm/typescript", version: "4.5.2" },
      ],
    }).status,
    "not-supported",
  );
  assert.equal(
    reader.supports({
      subject: "pkg:npm/next",
      version: "14.2.35",
      evidence: "declared",
      runtimes: [
        { purl: "pkg:generic/nodejs", version: "18.17.0" },
        { purl: "pkg:npm/react", version: "18.2.0" },
        { purl: "pkg:npm/react-dom", version: "18.2.0" },
      ],
    }).status,
    "supported",
  );
  assert.equal(
    reader.supports({
      subject: "pkg:npm/next",
      version: "14.2.35",
      evidence: "declared",
      runtimes: [
        { purl: "pkg:generic/nodejs", version: "18.17.0" },
        { purl: "pkg:npm/react", version: "17.0.2" },
        { purl: "pkg:npm/react-dom", version: "18.2.0" },
      ],
    }).status,
    "not-supported",
  );
  const missing = reader.supports({
    subject: "pkg:npm/next",
    version: "14.2.35",
    evidence: "declared",
    runtimes: [
      { purl: "pkg:generic/nodejs", version: "18.17.0" },
      { purl: "pkg:npm/rxjs", version: "7.8.1" },
    ],
  });
  assert.equal(missing.status, "not-supported");
  assert.equal(
    missing.candidates.some((candidate) => candidate.constraints.some(({ status }) => status === "missing")),
    true,
  );
  // A prerelease framework version does not inherit stable release minima.
  assert.equal(
    reader.supports({
      subject: "pkg:npm/next",
      version: "16.0.0-rc.1",
      evidence: "documented",
      runtimes: [{ purl: "pkg:generic/nodejs", version: "20.9.0" }],
    }).status,
    "unknown",
  );
});

test("parser boundaries reject missing minima and preserve declared disjunctions", () => {
  assert.equal(parseNextDocumentation("<p>Upgrade guide</p>", 13, "2026-12-22"), undefined);
  const rows = parseNextManifests(
    JSON.stringify({
      versions: {
        "13.0.0": { engines: { node: ">=14.6.0" }, peerDependencies: { react: "^18.0.0-0", "react-dom": "^18.0.0-0" } },
        "13.5.11": { engines: { node: ">=16.14.0" }, peerDependencies: { react: "^18.2.0", "react-dom": "^18.2.0" } },
        "17.0.0": { engines: { node: ">=22" }, peerDependencies: { react: "^19.0.0", "react-dom": "^19.0.0" } },
      },
    }),
    "2026-12-22",
  );
  assert.equal(rows.length, 2);
  assert.ok(rows.every(({ kind, subject }) => kind === "declared" && subject === "pkg:npm/next"));
  assert.ok(rows.some(({ subjectVers }) => subjectVers.includes("13.5.11")));
  assert.ok(rows.every(({ subjectVers }) => !subjectVers.includes("17.0.0")));
});

test("checked-in coverage separates fixed cohort, unique facts, unresolved records and freshness", async () => {
  const { table } = await replayTable();
  const selection = await readJavascriptCompatibilitySelection();
  const metric = JSON.parse(await readFile(metricPath, "utf8")) as {
    schemaVersion: string;
    measuredAt: string;
    commit: string;
    baseline: { eligibleKeys: number; coverageDenominator: number; uniqueVerifiedFacts: number };
    candidate: {
      uniqueVerifiedFacts: number;
      coverageDenominator: number;
      fixedCohortCovered: number;
      addedUniqueVerifiedFacts: number;
    };
    unresolvedRecords: unknown[];
    sourceAge: { accessedAt: string; days: number; maxAgeDays: number };
    precision: { checkedCases: number; verifiedCases: number; ratio: number };
    replay: { identicalOnRepeat: boolean };
  };
  assert.equal(metric.schemaVersion, "ebb.metrics.v1");
  assert.match(metric.commit, /^[a-f0-9]{40}$/u);
  assert.equal(metric.baseline.coverageDenominator, selection.baseline.coverageDenominator);
  assert.equal(metric.baseline.eligibleKeys, selection.baseline.eligibleKeys.length);
  assert.equal(metric.candidate.coverageDenominator, selection.baseline.coverageDenominator);
  assert.equal(metric.candidate.uniqueVerifiedFacts, new Set(table.rows.map(rowKey)).size);
  assert.ok(metric.candidate.uniqueVerifiedFacts > metric.baseline.uniqueVerifiedFacts);
  assert.equal(
    metric.candidate.addedUniqueVerifiedFacts,
    metric.candidate.uniqueVerifiedFacts - metric.baseline.uniqueVerifiedFacts,
  );
  assert.equal(metric.candidate.fixedCohortCovered, 12);
  assert.deepEqual(metric.unresolvedRecords, []);
  assert.equal(metric.sourceAge.accessedAt, "2026-12-22");
  assert.ok(metric.sourceAge.days >= 0 && metric.sourceAge.days <= metric.sourceAge.maxAgeDays);
  assert.equal(metric.precision.ratio, 1);
  assert.ok(metric.precision.checkedCases > 0 && metric.precision.checkedCases === metric.precision.verifiedCases);
  assert.equal(metric.replay.identicalOnRepeat, true);
  assert.ok(JSON.parse(await readFile(JAVASCRIPT_COMPATIBILITY_SELECTION, "utf8")));
});
