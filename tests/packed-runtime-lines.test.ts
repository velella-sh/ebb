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
import { check, supportedVersions } from "@velella/ebb";
import { lookupProduct } from "@velella/ebb/lookup";

const rule = (line, deadline, extra) => ({
  id: "example.eol-" + line,
  ecosystem: "npm",
  purl: "pkg:npm/example",
  vers: "vers:semver/>=" + line + ".0.0|<" + (Number(line) + 1) + ".0.0",
  event: "scheduled-end-of-life",
  title: line,
  summary: line,
  severity: "low",
  deadline,
  ...extra,
  sources: [{ title: "Example", url: "https://example.com/rule" }],
  provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
});
const lts = rule("20", "2028-04-30", { releaseDate: "2023-04-18", lts: true });
const plain = rule("21", "2030-04-30", { releaseDate: "2023-10-17" });
const legacy = rule("19", "2027-04-30");
const asOf = "2026-12-13";
const rules = [lts, plain, legacy];
const all = supportedVersions("pkg:npm/example", { asOf, rules });
const only = supportedVersions("pkg:npm/example", { asOf, rules, ltsOnly: true });
const none = supportedVersions("pkg:npm/example", { asOf, rules: [plain, legacy], ltsOnly: true });
const found = await lookupProduct("node", "24.0.0");

console.log(JSON.stringify({
  ltsLine: all.lines.find((line) => line.id === "20.x"),
  plainLine: all.lines.find((line) => line.id === "21.x"),
  legacyLine: all.lines.find((line) => line.id === "19.x"),
  recommendation: all.recommendation,
  ltsRecommendation: only.recommendation,
  noneRecommendation: none.recommendation,
  noneReason: none.reason,
  lookupFinding: found.findings.map((finding) => Object.keys(finding)).length > 0,
  legacyStatus: check("pkg:generic/nodejs", "18.20.4").status,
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
      const manifest = JSON.parse(readFileSync(join(app, "node_modules", "@velella", "ebb", "package.json"), "utf8"));
      assert.equal(manifest.engines.node, ">=22");
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const out = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" }),
      ) as Record<string, any>;

      assert.equal(out.ltsLine.lts, true);
      assert.equal(out.ltsLine.releaseDate, "2023-04-18");
      assert.equal(out.plainLine.releaseDate, "2023-10-17");
      assert.equal("lts" in out.plainLine, false);
      assert.equal("lts" in out.legacyLine || "releaseDate" in out.legacyLine, false);
      assert.equal(out.recommendation.lineId, "21.x");
      assert.equal(out.ltsRecommendation.lineId, "20.x");
      assert.equal(out.noneRecommendation, null);
      assert.match(out.noneReason, /long-term support/);
      assert.equal(out.lookupFinding, true);
      assert.equal(out.legacyStatus, "end-of-life");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
