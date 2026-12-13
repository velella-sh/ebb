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
import { check, supportedVersions } from "@velella/ebb";
import { lookupProduct } from "@velella/ebb/lookup";

const asOf = "2026-12-13";
const node = supportedVersions("node", { asOf });
const nodeLts = supportedVersions("node", { asOf, ltsOnly: true });
const python = supportedVersions("python", { asOf });
const pythonLts = supportedVersions("python", { asOf, ltsOnly: true });
const found = await lookupProduct("node", "24.0.0");
const plain = await lookupProduct("python", "3.12.0");
const legacy = check("pkg:generic/nodejs", "18.20.4");

console.log(JSON.stringify({
  line24: node.lines.find((line) => line.id === "24.x"),
  line25: node.lines.find((line) => line.id === "25.x"),
  nodeRecommendation: node.recommendation,
  nodeLtsRecommendation: nodeLts.recommendation,
  pythonLine: python.lines.find((line) => line.id === "3.12"),
  pythonLtsRecommendation: pythonLts.recommendation,
  pythonLtsReason: pythonLts.reason,
  lookupLts: found.findings.map(({ releaseDate, lts }) => ({ releaseDate, lts })),
  lookupPlain: plain.findings.map(({ releaseDate, lts }) => ({ releaseDate, lts })),
  legacyStatus: legacy.status,
}));
`;

describe("packed package exposes runtime release lines", () => {
  it("answers both public entry points from a clean consumer", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-lines-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-runtime-lines-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const out = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" }),
      ) as Record<string, any>;

      // A line a vendor marks LTS carries its start date and the marker.
      assert.equal(out.line24.lts, true);
      assert.equal(out.line24.releaseDate, "2025-05-06");
      // A line without a vendor designation has a date but omits the marker.
      assert.equal(out.line25.releaseDate, "2025-10-15");
      assert.equal("lts" in out.line25, false);
      assert.equal("lts" in out.pythonLine, false);
      // Default recommendation is unchanged; ltsOnly only considers LTS lines.
      assert.equal(out.nodeRecommendation.lineId, "27.x");
      assert.equal(out.nodeLtsRecommendation.lineId, "26.x");
      // No eligible line: no recommendation and a stated reason.
      assert.equal(out.pythonLtsRecommendation, null);
      assert.match(out.pythonLtsReason, /long-term support/);
      assert.deepEqual(out.lookupLts, [{ releaseDate: "2025-05-06", lts: true }]);
      assert.equal(
        out.lookupPlain.every((finding: { lts?: true }) => finding.lts === undefined),
        true,
      );
      // Legacy verdicts do not depend on the new fields.
      assert.equal(out.legacyStatus, "end-of-life");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
