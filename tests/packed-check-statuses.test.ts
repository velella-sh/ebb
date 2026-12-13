import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const repoRoot = resolve(".");

// Runs the three bundled-data cases and the status vectors against the installed package.
const consumer = `
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { check } from "@velella/ebb";
import { createEbb } from "@velella/ebb/create";

const AS_OF = "2026-04-01";
const shape = ({ status, matches, coverage }) => ({ status, matches: matches.length, coverage: coverage ?? null });
const bundled = {
  affected: shape(check("pkg:generic/golang", "1.25.4", AS_OF)),
  notAffected: shape(check("pkg:generic/golang", "1.26.0", AS_OF)),
  noData: shape(check("pkg:npm/ebb-spec-unknown-example", "1.0.0", AS_OF)),
  versionless: check("pkg:npm/ebb-spec-unknown-example").status,
};

const path = createRequire(import.meta.url).resolve("@velella/ebb/package.json").replace("package.json", "conformance/vectors/requirements.json");
const vectors = JSON.parse(readFileSync(path, "utf8")).filter(({ id }) => id.startsWith("coverage-"));
const contract = vectors.map(({ id, rules, query, expected }) => {
  const result = createEbb({ ecosystems: [rules] }).check(query.purl, query.version, query.asOf);
  return { id, status: result.status, coverage: result.coverage ?? null, expected: [expected.status, expected.coverage ?? null] };
});
console.log(JSON.stringify({ bundled, contract }));
`;

describe("packed package reports check statuses", () => {
  it("distinguishes affected, not-affected and no-data from a clean consumer", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-statuses-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-statuses-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const { bundled, contract } = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" }),
      ) as {
        bundled: Record<string, unknown>;
        contract: { id: string; status: string; coverage: string | null; expected: [string, string | null] }[];
      };

      assert.notEqual((bundled.affected as { status: string }).status, "ok");
      assert.deepEqual(bundled.notAffected, { status: "ok", matches: 0, coverage: null });
      assert.deepEqual(bundled.noData, { status: "ok", matches: 0, coverage: "none" });
      assert.equal(bundled.versionless, "no-data");

      assert.equal(contract.length, 3);
      for (const { id, status, coverage, expected } of contract) {
        assert.deepEqual([status, coverage], expected, id);
      }
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
