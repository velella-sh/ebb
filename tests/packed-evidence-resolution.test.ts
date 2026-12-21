import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "@velella/ebb";
import {
  documentedSupport,
  firstSupporting,
  resolveEvidence,
  supports,
} from "@velella/ebb/compat";

const root = process.argv[2];
const cases = JSON.parse(readFileSync(join(root, "tests/conformance/evidence-resolution/cases.json"), "utf8"));
const positive = JSON.parse(readFileSync(join(root, "tests/conformance/evidence-resolution/positive.json"), "utf8"));
const tables = ["runtime-support.compat.json", "runtime-support-declared.compat.json"].map((name) =>
  JSON.parse(readFileSync(join(root, "registry/tables", name), "utf8")),
);

const lifecycle = check(cases.lifecycle.purl, cases.lifecycle.version, cases.lifecycle.asOf);
const legacy = firstSupporting(cases.subject, cases.runtime, cases.runtimeVersion);
const documented = firstSupporting(cases.subject, cases.runtime, cases.runtimeVersion, {
  evidence: "documented",
});
const resolved = resolveEvidence(tables, positive.query);
assert.deepEqual(resolved, positive);
assert.equal(lifecycle.status, cases.lifecycle.status);
console.log(JSON.stringify({
  lifecycle: lifecycle.status,
  legacy: { status: legacy.status, version: legacy.version, kind: legacy.row.kind },
  documented: { status: documented.status, version: documented.version, kind: documented.row.kind },
  supports: cases.supports.map((vector) => {
    const answer = documentedSupport(cases.subject, vector.version, cases.runtime, cases.runtimeVersion);
    return { version: vector.version, status: answer.status, kind: answer.row.kind };
  }),
  legacySupports: cases.supports.map((vector) => {
    const answer = supports(cases.subject, vector.version, cases.runtime, cases.runtimeVersion);
    return { version: vector.version, status: answer.status, kind: answer.row.kind };
  }),
  prerelease: documentedSupport(cases.subject, cases.prerelease.version, cases.runtime, cases.prerelease.runtimeVersion).status,
  resolution: { schemaVersion: resolved.schemaVersion, status: resolved.status, sourceIds: resolved.sourceIds },
}));
`;

describe("packed package reproduces the evidence-resolution fixture offline", () => {
  it("runs check() and firstSupporting() against the packed candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-evidence-resolution-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-evidence-resolution-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs", repoRoot], { cwd: app, encoding: "utf8" }),
      ) as {
        lifecycle: string;
        legacy: { status: string; version: string; kind: string };
        documented: { status: string; version: string; kind: string };
        supports: { version: string; status: string; kind: string }[];
        prerelease: string;
        resolution: { schemaVersion: string; status: string; sourceIds: string[] };
      };
      const cases = JSON.parse(readFileSync("tests/conformance/evidence-resolution/cases.json", "utf8")) as {
        lifecycle: { status: string };
        supports: { status: string; kind: string }[];
        legacyFirstSupporting: { status: string; version: string; kind: string };
        documentedFirstSupporting: { status: string; version: string; kind: string };
        prerelease: { status: string };
      };
      assert.equal(output.lifecycle, cases.lifecycle.status);
      assert.deepEqual(output.legacy, {
        status: "supported",
        version: cases.legacyFirstSupporting.version,
        kind: cases.legacyFirstSupporting.kind,
      });
      assert.deepEqual(output.documented, {
        status: cases.documentedFirstSupporting.status,
        version: cases.documentedFirstSupporting.version,
        kind: cases.documentedFirstSupporting.kind,
      });
      assert.deepEqual(
        output.supports.map(({ status, kind }) => ({ status, kind })),
        cases.supports.map(({ status, kind }) => ({ status, kind })),
      );
      assert.equal(output.prerelease, cases.prerelease.status);
      assert.deepEqual(output.resolution, {
        schemaVersion: "ebb.evidence-resolution.v1",
        status: "supported",
        sourceIds: ["source-67dd1c01"],
      });
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
