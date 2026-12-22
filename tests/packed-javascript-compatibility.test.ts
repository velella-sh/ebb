import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

const consumer = `
import assert from "node:assert/strict";
import { requirementsOf, supports } from "@velella/ebb/compat";

const angular = "pkg:npm/%40angular/core";
const next = "pkg:npm/next";
const rows = requirementsOf(angular, "20.2.5");
assert.equal(rows.length > 0, true);
assert.equal(rows.some((row) => row.requires.length === 3), true);
assert.deepEqual(rows.find((row) => row.id?.startsWith("javascript-compatibility.angular.20.2"))?.requires.map(({ purl }) => purl), [
  "pkg:generic/nodejs",
  "pkg:npm/typescript",
  "pkg:npm/rxjs",
]);

const valid = supports({
  subject: angular,
  version: "20.2.5",
  runtimes: [
    { purl: "pkg:generic/nodejs", version: "22.12.0" },
    { purl: "pkg:npm/typescript", version: "5.8.1" },
    { purl: "pkg:npm/rxjs", version: "7.8.1" },
  ],
});
assert.equal(valid.status, "supported");
assert.equal(valid.acceptedRowIds.some((id) => id.startsWith("javascript-compatibility.angular.20.2")), true);

const crossRow = supports({
  subject: angular,
  version: "20.2.5",
  runtimes: [
    { purl: "pkg:generic/nodejs", version: "18.19.1" },
    { purl: "pkg:npm/typescript", version: "5.8.1" },
    { purl: "pkg:npm/rxjs", version: "7.8.1" },
  ],
});
assert.equal(crossRow.status, "not-supported");
assert.deepEqual(crossRow.acceptedRowIds, []);

const documented = supports({
  subject: next,
  version: "15.2.0",
  evidence: "documented",
  runtimes: [
    { purl: "pkg:generic/nodejs", version: "18.18.0" },
    { purl: "pkg:npm/typescript", version: "4.5.2" },
  ],
});
assert.equal(documented.status, "supported");
assert.equal(documented.candidates.every(({ kind }) => kind === "documented"), true);

const declared = supports({
  subject: next,
  version: "14.2.35",
  evidence: "declared",
  runtimes: [
    { purl: "pkg:generic/nodejs", version: "18.17.0" },
    { purl: "pkg:npm/react", version: "18.2.0" },
    { purl: "pkg:npm/react-dom", version: "18.2.0" },
  ],
});
assert.equal(declared.status, "supported");
assert.equal(declared.candidates.every(({ kind }) => kind === "declared"), true);

const badPeer = supports({
  subject: next,
  version: "14.2.35",
  evidence: "declared",
  runtimes: [
    { purl: "pkg:generic/nodejs", version: "18.17.0" },
    { purl: "pkg:npm/react", version: "17.0.2" },
    { purl: "pkg:npm/react-dom", version: "18.2.0" },
  ],
});
assert.equal(badPeer.status, "not-supported");

const missingPeer = supports({
  subject: next,
  version: "14.2.35",
  evidence: "declared",
  runtimes: [
    { purl: "pkg:generic/nodejs", version: "18.17.0" },
    { purl: "pkg:npm/rxjs", version: "7.8.1" },
  ],
});
assert.equal(missingPeer.candidates.some((candidate) => candidate.constraints.some(({ status }) => status === "missing")), true);

const prerelease = supports({
  subject: next,
  version: "16.0.0-rc.1",
  evidence: "documented",
  runtimes: [{ purl: "pkg:generic/nodejs", version: "20.9.0" }],
});
assert.equal(prerelease.status, "unknown");

console.log(JSON.stringify({
  schemaVersion: valid.schemaVersion,
  valid: valid.status,
  crossRow: crossRow.status,
  documented: documented.status,
  declared: declared.status,
  badPeer: badPeer.status,
  missingPeer: missingPeer.status,
  prerelease: prerelease.status,
}));
`;

describe("packed package evaluates joint JavaScript compatibility offline", () => {
  it("runs supports() and requirementsOf() against the packed candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-javascript-compatibility-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({
          name: "ebb-javascript-compatibility-consumer",
          version: "1.0.0",
          private: true,
          type: "module",
        }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" })) as {
        schemaVersion: string;
        valid: string;
        crossRow: string;
        documented: string;
        declared: string;
        badPeer: string;
        missingPeer: string;
        prerelease: string;
      };
      assert.deepEqual(output, {
        schemaVersion: "ebb.javascript-compatibility.v1",
        valid: "supported",
        crossRow: "not-supported",
        documented: "supported",
        declared: "supported",
        badPeer: "not-supported",
        missingPeer: "not-supported",
        prerelease: "unknown",
      });
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
