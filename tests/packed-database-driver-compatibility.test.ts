import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { requirementsOf, supports } from "@velella/ebb/compat";

const pgjdbc = "pkg:maven/org.postgresql/postgresql";
const connectorj = "pkg:maven/com.mysql/mysql-connector-j";
const java = "pkg:generic/java";
const postgresql = "pkg:generic/postgresql";
const mysql = "pkg:generic/mysql";

const rows = requirementsOf(pgjdbc, "42.7.15");
assert.equal(rows.length, 1);
assert.deepEqual(rows[0].requires.map(({ purl }) => purl), [java, postgresql]);
assert.equal(rows[0].source.url, "https://jdbc.postgresql.org/download/");

const askPg = (version, javaVersion, serverVersion, extra) =>
  supports({
    subject: pgjdbc,
    version,
    runtimes: [
      { purl: java, version: javaVersion },
      { purl: postgresql, version: serverVersion },
      ...(extra ? [extra] : []),
    ],
  });

const valid = askPg("42.7.15", "17", "16.4");
assert.equal(valid.schemaVersion, "ebb.database-driver-compatibility.v1");
assert.equal(valid.status, "supported");
assert.deepEqual(valid.acceptedRowIds, ["database-driver-compatibility.pgjdbc.42.7.15"]);

const oldServer = askPg("42.7.15", "17", "8.3");
assert.equal(oldServer.status, "not-supported");
assert.deepEqual(
  oldServer.candidates[0].constraints.map(({ status }) => status),
  ["matched", "mismatched"],
);

const oldJvm = askPg("42.7.15", "7", "16.4");
assert.equal(oldJvm.status, "not-supported");
assert.deepEqual(
  oldJvm.candidates[0].constraints.map(({ status }) => status),
  ["mismatched", "matched"],
);

const missingServer = askPg("42.2.30", "7", "16.4");
assert.equal(missingServer.status, "unknown");
assert.equal(
  missingServer.candidates[0].constraints.some(({ status }) => status === "missing"),
  true,
);

const missingThird = askPg("42.7.15", "17", "16.4", { purl: "pkg:generic/openssl", version: "3.0" });
assert.equal(missingThird.status, "unknown");
assert.deepEqual(
  missingThird.candidates[0].constraints.map(({ status }) => status),
  ["matched", "matched", "missing"],
);

const askMysql = (version, javaVersion, serverVersion) =>
  supports({
    subject: connectorj,
    version,
    runtimes: [
      { purl: java, version: javaVersion },
      { purl: mysql, version: serverVersion },
    ],
  });

const mysql81 = askMysql("8.1.0", "8", "5.7.44");
assert.equal(mysql81.status, "supported");
const historical = supports({
  subject: connectorj,
  version: "8.1.0",
  observedAt: "2024-01-01",
  runtimes: [
    { purl: java, version: "8" },
    { purl: mysql, version: "5.7.44" },
  ],
});
assert.equal(historical.status, "supported");
assert.equal(requirementsOf(connectorj, "8.1.0")[0]?.observedAt, "2023-10-05");
const mysql2610 = askMysql("26.10.0", "17", "8.4.2");
assert.equal(mysql2610.status, "supported");
const mysqlOldMajor = askMysql("26.10.0", "17", "8.0.36");
assert.equal(mysqlOldMajor.status, "not-supported");
const unknown = askMysql("9.1.0", "17", "8.0.36");
assert.equal(unknown.status, "unknown");

console.log(JSON.stringify({
  schemaVersion: valid.schemaVersion,
  valid: valid.status,
  oldServer: oldServer.status,
  oldJvm: oldJvm.status,
  missingServer: missingServer.status,
  missingThird: missingThird.status,
  mysql81: mysql81.status,
  mysql2610: mysql2610.status,
  mysqlOldMajor: mysqlOldMajor.status,
  unknown: unknown.status,
  requirements: rows.length,
  sourceUrls: [...new Set(valid.candidates.map(({ source }) => source.url))],
}));
`;

describe("packed package evaluates joint database driver compatibility offline", () => {
  it("runs supports() and requirementsOf() against the clean candidate and records evidence", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-database-driver-compatibility-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({
          name: "ebb-database-driver-compatibility-consumer",
          version: "1.0.0",
          private: true,
          type: "module",
        }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const manifest = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" })) as {
        schemaVersion: string;
        valid: string;
        oldServer: string;
        oldJvm: string;
        missingServer: string;
        missingThird: string;
        mysql81: string;
        mysql2610: string;
        mysqlOldMajor: string;
        unknown: string;
        requirements: number;
        sourceUrls: string[];
      };
      assert.deepEqual(output, {
        schemaVersion: "ebb.database-driver-compatibility.v1",
        valid: "supported",
        oldServer: "not-supported",
        oldJvm: "not-supported",
        missingServer: "unknown",
        missingThird: "unknown",
        mysql81: "supported",
        mysql2610: "supported",
        mysqlOldMajor: "not-supported",
        unknown: "unknown",
        requirements: 1,
        sourceUrls: ["https://jdbc.postgresql.org/download/"],
      });

      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const commit =
        process.env.GITHUB_SHA ??
        execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      const report = {
        schemaVersion: "ebb.database-driver-compatibility.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          table: sha256(readFileSync(resolve(repoRoot, "registry/tables/database-driver-compatibility.compat.json"))),
          selection: sha256(
            readFileSync(resolve(repoRoot, "tools/importers/selection/database-driver-compatibility.json")),
          ),
          schema: sha256(readFileSync(resolve(repoRoot, "schemas/database-driver-compatibility.v1.schema.json"))),
        },
        cases: [
          { id: "pgjdbc-java17-postgresql16", category: "positive", result: "pass" },
          { id: "pgjdbc-java17-postgresql8.3", category: "negative", result: "pass" },
          { id: "pgjdbc-java7-postgresql16", category: "negative", result: "pass" },
          { id: "pgjdbc-42.2.30-missing-server", category: "uncertain", result: "pass" },
          { id: "pgjdbc-third-axis-missing", category: "uncertain", result: "pass" },
          { id: "connectorj-8.1-mysql5.7", category: "positive", result: "pass" },
          { id: "connectorj-26.10-mysql8.4", category: "positive", result: "pass" },
          { id: "connectorj-26.10-mysql8.0", category: "negative", result: "pass" },
        ],
        result: "pass",
      };
      const reportPath = join(tempRoot, "database-driver-compatibility-report.json");
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
      const written = JSON.parse(readFileSync(reportPath, "utf8")) as typeof report;
      assert.equal(written.result, "pass");
      assert.equal(written.version, manifest.version);
      assert.equal(written.dataVersion, manifest.version);
      assert.match(written.commit, /^[a-f0-9]{40}$/u);
      assert.equal(
        written.runUrl === null || /^https:\/\/github\.com\/.+\/actions\/runs\/\d+$/u.test(written.runUrl),
        true,
      );
      for (const digest of Object.values(written.artifactDigests)) assert.match(digest, /^[a-f0-9]{64}$/u);
      assert.ok(written.cases.some(({ category }) => category === "positive"));
      assert.ok(written.cases.some(({ category }) => category === "negative"));
      assert.ok(written.cases.some(({ category }) => category === "uncertain"));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
