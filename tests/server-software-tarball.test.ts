import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { packageTarball } from "./package-tarball.js";

const consumer = `
import assert from "node:assert/strict";
import { Socket } from "node:net";
import report from "./coverage.json" with { type: "json" };

function offline() { throw new Error("Packed lifecycle checks must be offline"); }
Socket.prototype.connect = offline;
globalThis.fetch = offline;
const { check } = await import("@velella/ebb");
const asOf = report.measuredAt;

for (const { purl, checks, addedRules, addedImageRules, exclusion } of report.items) {
  assert.equal(checks.length, addedRules + addedImageRules, purl);
  if (exclusion) assert.equal(checks.length, 0, purl);
  for (const expected of checks) {
    const label = expected.purl + "@" + expected.version;
    const result = check(expected.purl, expected.version, { asOf });
    assert.equal(result.status, expected.status, label);
    assert.deepEqual(result.matches.map(match => match.ruleId), [expected.ruleId], label);
    const [match] = result.matches;
    assert.equal(match.date, expected.deadline, label);
    assert.equal(match.datePrecision, expected.precision, label);
    assert.equal(match.reviewedAt, asOf, label);
    assert.ok(match.sources.every(source => source.archiveUrl && source.accessedAt === asOf), label);
  }
}

for (const [purl, version] of [
  ["pkg:maven/org.apache.tomcat/tomcat", "10.1.1"],
  ["pkg:generic/hashicorp-vault", "1.19.0"],
  ["pkg:generic/istio", "1.32.0"],
  ["pkg:generic/opensearch", "2.19.8"],
  ["pkg:docker/library/cassandra", "3"],
  ["pkg:docker/library/rabbitmq", "4-management"],
  ["pkg:docker/library/tomcat", "9-jdk21"],
  ["pkg:docker/library/elasticsearch", "9.4.10"],
]) {
  const result = check(purl, version, { asOf });
  assert.equal(
    result.status,
    result.coverage === "none" || result.reason === "before-oldest-line" ? "no-data" : "ok",
    purl + "@" + version,
  );
}

assert.equal(check("pkg:generic/sql-server", "13.0.6300.2", { asOf }).matches[0].date, "2026-07-14");
assert.equal(check("pkg:generic/cassandra", "3.11.17", { asOf }).matches[0].date, "2024-09-05");
assert.equal(check("pkg:generic/oracle-database", "21.3.0", { asOf }).matches[0].datePrecision, "month");
assert.equal(check("pkg:generic/rabbitmq", "4.3.9", { asOf }).matches[0].date, "2027-01-31");
`;

test("packed check reproduces the server and database coverage report offline", () => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-server-software-"));
  try {
    const tarball = packageTarball(process.cwd(), temp);
    writeFileSync(join(temp, "package.json"), '{"private":true,"type":"module"}');
    writeFileSync(join(temp, "coverage.json"), readFileSync("metrics/coverage/server-software.json"));
    writeFileSync(join(temp, "consumer.mjs"), consumer);
    const env = { ...process.env, EBB_DATA_DIR: join(temp, "data") };
    execFileSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
      { cwd: temp, env },
    );
    execFileSync(process.execPath, ["consumer.mjs"], { cwd: temp, env });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
