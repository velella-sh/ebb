import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCompatibilityReader } from "../../src/compat.js";
import {
  CONNECTOR_J_SNAPSHOTS,
  PGJDBC_URL,
  databaseDriverCompatibilityImporter,
  parseConnectorJCompatibility,
  parsePgJdbcDownload,
} from "../../tools/importers/database-driver-compatibility.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { execute } from "../../tools/importers/run.js";
import {
  DATABASE_DRIVER_COMPATIBILITY_SELECTION,
  baselineDigest,
  eligibleKeys,
  readDatabaseDriverCompatibilitySelection,
  rowKey,
  validateDatabaseDriverCompatibilitySelection,
} from "../../tools/importers/selection/database-driver-compatibility.js";

const recordingPath = "tests/importers/recordings/database-driver-compatibility/fixture.json";
const metricPath = "metrics/coverage/database-driver-compatibility.json";
const pgjdbc = "pkg:maven/org.postgresql/postgresql";
const connectorj = "pkg:maven/com.mysql/mysql-connector-j";
const java = "pkg:generic/java";
const postgresql = "pkg:generic/postgresql";
const mysql = "pkg:generic/mysql";

async function replayTable() {
  return execute(databaseDriverCompatibilityImporter(), { replay: recordingPath });
}

test("frozen selection baseline and resumed replay produce identical eligible keys and denominator", async () => {
  const selection = await readDatabaseDriverCompatibilitySelection();
  validateDatabaseDriverCompatibilitySelection(selection);
  const fixture = JSON.parse(await readFile(recordingPath, "utf8")) as {
    responses: { url: string; sha256: string }[];
  };
  const responses = new Map(fixture.responses.map((response) => [response.url, response.sha256]));
  assert.equal(selection.inputs.length, 11);
  assert.ok(selection.inputs.every(({ url, sha256 }) => responses.get(url) === sha256));
  assert.ok(selection.inputs.every(({ sha256 }) => /^[a-f0-9]{64}$/u.test(sha256)));
  assert.equal(selection.cursor.resumeAfterPage, null);
  assert.ok(selection.skippedScopes.length >= 6);

  const full = await replayTable();
  assert.equal(full.table.rows.length, 13);
  assert.deepEqual(full.notes, []);
  const keys = eligibleKeys(full.table.rows);
  assert.equal(keys.length, 13);
  assert.deepEqual(selection.baseline.eligibleKeys, keys);
  assert.equal(selection.baseline.coverageDenominator, 13);
  assert.equal(selection.baseline.digest, baselineDigest(keys));
  assert.equal(
    selection.baseline.digest,
    createHash("sha256")
      .update(`${keys.join("\n")}\n`)
      .digest("hex"),
  );

  const recording = await readRecording(recordingPath);
  const directory = await mkdtemp(join(tmpdir(), "ebb-database-driver-compatibility-"));
  try {
    let paused = false;
    try {
      const first = await scanCheckpoint(replayContext(recording), directory, "selection-pin", 2);
      await databaseDriverCompatibilityImporter().import(first);
    } catch (error) {
      paused = /request cap/u.test((error as Error).message);
      assert.equal(paused, true);
    }
    assert.equal(paused, true);
    const resumed = await scanCheckpoint(replayContext(recording), directory, "selection-pin", 20);
    const second = await databaseDriverCompatibilityImporter().import(resumed);
    assert.deepEqual(second.table, full.table);
    assert.deepEqual(await replayTable(), full);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("pgJDBC rows keep JVM minima separate and leave undocumented server ranges unknown", async () => {
  const { table } = await replayTable();
  const reader = createCompatibilityReader([table]);
  const rows = table.rows.filter(({ subject }) => subject === pgjdbc);
  assert.equal(rows.length, 3);
  const current = rows.find(({ id }) => id === "database-driver-compatibility.pgjdbc.42.7.15");
  const jre7 = rows.find(({ id }) => id === "database-driver-compatibility.pgjdbc.42.2.30");
  const jre6 = rows.find(({ id }) => id === "database-driver-compatibility.pgjdbc.42.2.27");
  assert.ok(current && jre7 && jre6);
  assert.deepEqual(current.requires, [
    { purl: java, vers: "vers:intdot/>=8" },
    { purl: postgresql, vers: "vers:semver/>=8.4.0" },
  ]);
  assert.deepEqual(jre7.requires, [{ purl: java, vers: "vers:intdot/>=7" }]);
  assert.deepEqual(jre6.requires, [{ purl: java, vers: "vers:intdot/>=6" }]);
  assert.match(jre7.note ?? "", /server axis stays unknown/u);
  assert.equal(jre7.subjectVers, "vers:maven/42.2.30|42.2.30.jre7");
  assert.equal(reader.requirementsOf(pgjdbc, "42.7.15").length, 1);
  assert.equal(reader.requirementsOf(pgjdbc, "42.2.30.jre7").length, 1);

  const ask = (version: string, javaVersion: string, serverVersion: string) =>
    reader.supports({
      subject: pgjdbc,
      version,
      runtimes: [
        { purl: java, version: javaVersion },
        { purl: postgresql, version: serverVersion },
      ],
    });
  assert.equal(ask("42.7.15", "17", "16.4").status, "supported");
  const oldJvm = ask("42.7.15", "7", "16.4");
  assert.equal(oldJvm.status, "not-supported");
  assert.deepEqual(
    oldJvm.candidates[0]?.constraints.map(({ status }) => status),
    ["mismatched", "matched"],
  );
  const oldServer = ask("42.7.15", "17", "8.3");
  assert.equal(oldServer.status, "not-supported");
  assert.deepEqual(
    oldServer.candidates[0]?.constraints.map(({ status }) => status),
    ["matched", "mismatched"],
  );
  assert.equal(ask("42.2.30", "7", "16.4").status, "unknown");
  assert.equal(ask("42.2.30", "6", "16.4").status, "not-supported");
  assert.equal(ask("42.2.27", "6", "16.4").status, "unknown");
  const thirdAxis = reader.supports({
    subject: pgjdbc,
    version: "42.7.15",
    runtimes: [
      { purl: java, version: "17" },
      { purl: postgresql, version: "16.4" },
      { purl: "pkg:generic/openssl", version: "3.0" },
    ],
  });
  assert.equal(thirdAxis.status, "unknown");
  assert.deepEqual(
    thirdAxis.candidates[0]?.constraints.map(({ status }) => status),
    ["matched", "matched", "missing"],
  );
});

test("Connector/J lines map server and JRE ranges and reject unsupported previous majors", async () => {
  const { table } = await replayTable();
  const reader = createCompatibilityReader([table]);
  const rows = table.rows.filter(({ subject }) => subject === connectorj);
  assert.equal(rows.length, 10);
  assert.ok(rows.every((row) => row.kind === "documented" && row.requires.length === 2));
  assert.ok(rows.every((row) => row.requires[0]?.purl === java));
  assert.ok(rows.every((row) => row.requires[1]?.purl === mysql));
  const row81 = rows.find((row) => row.id?.endsWith(".connectorj.8.1"));
  const row97 = rows.find((row) => row.id?.endsWith(".connectorj.9.7"));
  const row2610 = rows.find((row) => row.id?.endsWith(".connectorj.26.10"));
  assert.ok(row81 && row97 && row2610);
  assert.equal(row81.requires[1]?.vers, "vers:semver/>=5.7.0|<5.8.0|>=8.0.0|<8.2.0");
  assert.equal(row97.requires[1]?.vers, "vers:semver/>=8.0.0");
  assert.equal(row2610.requires[1]?.vers, "vers:semver/>=8.4.0");
  assert.equal(row81.source.url, "https://dev.mysql.com/doc/connector-j/8.1/en/connector-j-versions.html");
  assert.equal(row81.observedAt, "2023-10-05");

  const ask = (version: string, javaVersion: string, serverVersion: string, observedAt?: string) =>
    reader.supports({
      subject: connectorj,
      version,
      runtimes: [
        { purl: java, version: javaVersion },
        { purl: mysql, version: serverVersion },
      ],
      ...(observedAt ? { observedAt } : {}),
    });
  assert.equal(ask("8.1.0", "8", "5.7.44").status, "supported");
  assert.equal(ask("8.1.0", "17", "8.0.36").status, "supported");
  assert.equal(ask("8.1.0", "17", "8.0.36", "2024-01-01").status, "supported");
  assert.equal(ask("8.1.0", "17", "8.0.36", "2023-10-04").status, "unknown");
  assert.equal(ask("8.1.0", "17", "8.2.0").status, "not-supported");
  assert.equal(ask("9.7.0", "17", "8.0.36").status, "supported");
  assert.equal(ask("9.7.0", "17", "5.7.44").status, "not-supported");
  assert.equal(ask("26.10.0", "17", "8.4.2").status, "supported");
  assert.equal(ask("26.10.0", "7", "8.4.2").status, "not-supported");
  const previousMajor = ask("26.10.0", "17", "8.0.36");
  assert.equal(previousMajor.status, "not-supported");
  assert.deepEqual(
    previousMajor.candidates[0]?.constraints.map(({ status }) => status),
    ["matched", "mismatched"],
  );
  assert.equal(ask("9.1.0", "17", "8.0.36").status, "unknown");
  assert.equal(ask("26.10.0", "17", "8.3.0").status, "not-supported");
});

test("parser boundaries reject missing documents and preserve missing server information", () => {
  assert.deepEqual(parsePgJdbcDownload("<html><body>No cards</body></html>", "2026-12-22"), []);
  assert.equal(parseConnectorJCompatibility("<p>Upgrade guide</p>", "2026-12-22"), undefined);
  const partial = parseConnectorJCompatibility(
    "<p>Here is some compatibility information for Connector/J 9.9: Connector/J 9.9 implements JDBC 4.2. JRE versions: Connector/J 9.9 supports JRE 8 or higher.</p>",
    "2026-12-22",
  );
  assert.ok(partial);
  assert.deepEqual(partial.requires, [{ purl: java, vers: "vers:intdot/>=8" }]);
  assert.match(partial.note ?? "", /MySQL server range is not stated/u);
});

test("checked-in coverage separates fixed cohort, unique facts, unresolved records and freshness", async () => {
  const { table } = await replayTable();
  const selection = await readDatabaseDriverCompatibilitySelection();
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
    sourceAge: { oldest: string; accessedAt: string; days: number; maxAgeDays: number };
    precision: { checkedCases: number; verifiedCases: number; ratio: number };
    replay: { identicalOnRepeat: boolean };
    inventoryGrowth: { documentedRows: number; pgjdbcBuilds: number; connectorjLines: number };
  };
  assert.equal(metric.schemaVersion, "ebb.metrics.v1");
  assert.match(metric.commit, /^[a-f0-9]{40}$/u);
  assert.equal(metric.baseline.coverageDenominator, selection.baseline.coverageDenominator);
  assert.equal(metric.baseline.eligibleKeys, selection.baseline.eligibleKeys.length);
  assert.equal(metric.candidate.coverageDenominator, selection.baseline.coverageDenominator);
  assert.equal(metric.candidate.uniqueVerifiedFacts, new Set(table.rows.map(rowKey)).size);
  assert.equal(metric.candidate.fixedCohortCovered, 13);
  assert.ok(metric.candidate.uniqueVerifiedFacts > metric.baseline.uniqueVerifiedFacts);
  assert.equal(
    metric.candidate.addedUniqueVerifiedFacts,
    metric.candidate.uniqueVerifiedFacts - metric.baseline.uniqueVerifiedFacts,
  );
  assert.equal(metric.candidate.fixedCohortCovered, 13);
  assert.ok(
    metric.unresolvedRecords.some((entry) => JSON.stringify(entry).includes("42.2.30")) &&
      metric.unresolvedRecords.some((entry) => JSON.stringify(entry).includes("42.2.27")),
  );
  assert.equal(metric.sourceAge.accessedAt, "2026-12-22");
  assert.ok(metric.sourceAge.days >= 0 && metric.sourceAge.days <= metric.sourceAge.maxAgeDays);
  assert.equal(metric.precision.ratio, 1);
  assert.ok(metric.precision.checkedCases > 0 && metric.precision.checkedCases === metric.precision.verifiedCases);
  assert.equal(metric.replay.identicalOnRepeat, true);
  assert.deepEqual(metric.inventoryGrowth, { pgjdbcBuilds: 3, connectorjLines: 10, documentedRows: 13 });
  assert.equal(selection.inputs.filter(({ url }) => url === PGJDBC_URL).length, 1);
  assert.equal(selection.inputs.length, CONNECTOR_J_SNAPSHOTS.length + 1);
  assert.ok(JSON.parse(await readFile(DATABASE_DRIVER_COMPATIBILITY_SELECTION, "utf8")));
});
