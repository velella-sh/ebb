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

const observe = (id, category, purl, version, ids) => {
  const { matches } = check(purl, version, { asOf: "2026-12-23" });
  assert.deepEqual(matches.map(({ ruleId }) => ruleId), ids, id);
  return { id, category, sources: matches.flatMap(({ sources }) => sources.map(({ url }) => url)) };
};

console.log(JSON.stringify([
  observe("old-tvos-sdk", "positive", "pkg:generic/tvos-sdk", "18.0.0", ["swift.app-store.tvos-sdk-below-26"]),
  observe("current-tvos-sdk", "negative", "pkg:generic/tvos-sdk", "26.0.0", []),
  observe("unnamed-platform", "uncertain", "pkg:generic/macos-sdk", "15.0.0", []),
]));
`;

describe("packed Apple submission rules", () => {
  it("answers check() and ebb timeline from the packed candidate", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-apple-submission-rules-"));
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
      const cli = join(app, "node_modules/@velella/ebb/dist/src/cli.js");
      const document = JSON.parse(
        execFileSync(
          process.execPath,
          [cli, "timeline", "pkg:generic/tvos-sdk@18.0.0", "--as-of", "2026-12-23", "--json"],
          {
            encoding: "utf8",
          },
        ),
      ) as { operations: { operation: string; status: string }[] };
      assert.deepEqual(
        document.operations.map(({ operation, status }) => [operation, status]),
        [
          ["create", "blocked"],
          ["update", "blocked"],
        ],
      );
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const { version } = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(
        `apple-submission-rules-7 acceptance report: ${JSON.stringify({
          runUrl,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
          version,
          artifactDigests: {
            tarball: sha256(tarball),
            registry: sha256("registry/swift.json"),
          },
          cases,
          result: "pass",
        })}`,
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
