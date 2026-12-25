import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { packageTarball } from "../package-tarball.js";

const verify = `
import assert from "node:assert/strict";
import { Socket } from "node:net";
import report from "./coverage.json" with { type: "json" };

function offline() { throw new Error("OS coverage attempted a network request"); }
Socket.prototype.connect = offline;
globalThis.fetch = offline;

const { check } = await import("@velella/ebb");
const { baseImageOf } = await import("@velella/ebb/compat");
const asOf = report.measuredAt;
for (const { product, checks, images } of report.items) {
  for (const { purl, version, status, dates, precision, extendedSupportUntil } of checks) {
    const result = check(purl, version, asOf);
    const label = purl + "@" + version;
    const expectedStatus =
      status === "ok" && (result.coverage === "none" || result.reason === "before-oldest-line") ? "no-data" : status;
    assert.equal(result.status, expectedStatus, label);
    assert.deepEqual(result.matches.map(match => match.date), dates, label);
    assert.equal(result.matches[0]?.datePrecision, precision, label);
    assert.equal(result.extendedSupportUntil, extendedSupportUntil, label);
    if (product === "macos") assert.equal(result.coverage, "none", label);
    for (const { sources } of result.matches) {
      assert.ok(sources.every(source => source.archiveUrl && source.accessedAt), label);
    }
  }
  for (const { purl, tag, os, version, dates } of images) {
    const base = baseImageOf(purl, tag);
    const label = purl + ":" + tag;
    assert.equal(base.status, "known", label);
    assert.deepEqual([base.purl, base.version], [os, version], label);
    assert.deepEqual(check(base.purl, base.version, asOf).matches.map(match => match.date), dates, label);
    assert.deepEqual(check(purl, tag, asOf).matches, [], label);
  }
}
assert.deepEqual(baseImageOf("pkg:docker/library/fedora", "rawhide"), { status: "unknown" });
assert.deepEqual(baseImageOf("pkg:docker/library/almalinux", "10-kitten"), { status: "unknown" });
assert.deepEqual(baseImageOf("pkg:docker/mcr.microsoft.com/windows/servercore", "latest"), { status: "unknown" });
assert.equal(check("pkg:generic/windows-server", "2019", "2029-01-09").status, "end-of-life");
`;

test("packed OS and official image verdicts respect the publisher's release and edition scope", () => {
  const root = process.cwd();
  const tmp = mkdtempSync(join(tmpdir(), "ebb-os-coverage-"));
  try {
    const tarball = packageTarball(root, tmp);
    writeFileSync(join(tmp, "package.json"), '{"private":true,"type":"module"}');
    writeFileSync(join(tmp, "coverage.json"), readFileSync("metrics/coverage/os-releases.json"));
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
