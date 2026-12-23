import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { packageTarball } from "./package-tarball.js";

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const sha256 = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

const consumer = `
import assert from "node:assert/strict";
import { check } from "@velella/ebb";

const observe = (id, category, provider, version, asOf, expected) => {
  const result = check("pkg:generic/" + provider, version, { asOf, context: { provider: "cloud" } });
  const rules = result.matches.filter((match) => match.consequences);
  const statuses = {};
  for (const match of rules)
    for (const { operation, status } of match.consequences.operations)
      if (statuses[operation] !== "restricted" && statuses[operation] !== "uncertain") statuses[operation] = status;
  assert.deepEqual(statuses, expected, id);
  const sources = rules.flatMap((match) => match.consequences.milestones.map(({ source }) => source.url));
  return { id, category, statuses, sources: [...new Set(sources)] };
};

console.log(JSON.stringify([
  observe("retired-minor", "positive", "aws-rds/postgres", "14.19", "2026-12-22",
    { use: "restricted", update: "uncertain", none: "available" }),
  observe("supported-minor-of-same-major", "negative", "aws-rds/postgres", "14.21", "2026-12-22",
    { use: "available", update: "available", none: "available" }),
  observe("unknown-enrollment", "uncertain", "aws-rds/postgres", "14.21", "2027-03-02",
    { use: "restricted", update: "uncertain", none: "uncertain" }),
]));
`;

describe("packed managed database depth", () => {
  it("answers check() for two minors of one major without asserting a charge", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-managed-database-depth-"));
    try {
      const tarball = packageTarball(resolve("."), tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(join(app, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }));
      execFileSync(npmCmd, ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const cases = JSON.parse(execFileSync(process.execPath, ["consumer.mjs"], { cwd: app, encoding: "utf8" })) as {
        id: string;
        sources: string[];
      }[];
      assert.equal(cases.length, 3);
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const { version } = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(
        `managed-database-depth acceptance report: ${JSON.stringify({
          runUrl,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
          version,
          artifactDigests: { tarball: sha256(tarball), registry: sha256("registry/database.json") },
          cases,
          result: "pass",
        })}`,
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
