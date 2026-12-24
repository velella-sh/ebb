import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { packageTarball } from "../package-tarball.js";

const verify = `
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { Socket } from "node:net";
import report from "./coverage.json" with { type: "json" };

function offline() { throw new Error("Developer tool coverage attempted a network request"); }
Socket.prototype.connect = offline;
globalThis.fetch = offline;

const { check } = await import("@velella/ebb");
const cli = "./node_modules/@velella/ebb/dist/src/bin.js";
for (const { product, purl, checks, history, disposition } of report.items) {
  assert.ok(checks.length > 0, product);
  for (const { purl: identity = purl, version, status, date, precision, ruleId } of checks) {
    const result = check(identity, version, report.measuredAt);
    const label = identity + "@" + version;
    assert.equal(result.status, result.coverage === "none" && status === "ok" ? "no-data" : status, label);
    if (ruleId) {
      assert.deepEqual(result.matches.map(match => match.ruleId), [ruleId], label);
      assert.equal(result.matches[0].date, date, label);
      assert.equal(result.matches[0].datePrecision, precision, label);
      assert.ok(result.matches[0].sources.every(source => source.archiveUrl && source.accessedAt), label);
    } else {
      assert.deepEqual(result.matches, [], label);
      if (disposition === "release-history-only") assert.equal(result.coverage, "none", label);
    }
  }
  const output = spawnSync(process.execPath, [cli, "versions", purl, "--as-of", report.measuredAt, "--json"], { encoding: "utf8" });
  assert.equal(output.status, 0, output.stderr);
  const versions = JSON.parse(output.stdout);
  assert.equal(versions.history.source.url, history.source, purl);
  assert.ok(versions.history.lines.some(({ id, latest }) => id === history.line && latest === history.latest), purl);
  if (disposition === "release-history-only") assert.deepEqual(versions.lines, [], purl);
}
`;

test("installed Ebb reports publisher-backed developer tool verdicts and release history offline", () => {
  const root = process.cwd();
  const tmp = mkdtempSync(join(tmpdir(), "ebb-dev-tools-"));
  try {
    const tarball = packageTarball(root, tmp);
    writeFileSync(join(tmp, "package.json"), '{"private":true,"type":"module"}');
    cpSync("metrics/coverage/dev-tools.json", join(tmp, "coverage.json"));
    writeFileSync(join(tmp, "verify.mjs"), verify);
    const env = { ...process.env, EBB_DATA_DIR: join(tmp, "data") };
    execFileSync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
      { cwd: tmp, env },
    );
    execFileSync(process.execPath, ["verify.mjs"], { cwd: tmp, env });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
