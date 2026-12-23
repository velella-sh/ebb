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
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

// The library, CLI JSON and MCP must return the same document for the postponed deadline, without network access.
const consumer = `
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decisionDiff } from "@velella/ebb";

globalThis.fetch = () => { throw new Error("decision diff attempted network access"); };

const directory = join(process.argv[2], "tests/conformance/decision-diff");
const { input } = JSON.parse(readFileSync(join(directory, "cases.json"), "utf8"));
writeFileSync("old.json", JSON.stringify(input.snapshots.from));
writeFileSync("new.json", JSON.stringify(input.snapshots.to));
const library = decisionDiff(input);

const bin = "node_modules/@velella/ebb/dist/src/bin.js";
const env = { ...process.env, EBB_OFFLINE: "1" };
const cli = JSON.parse(execFileSync(process.execPath, [
  bin, "decision-diff", input.purl, input.version, "--from", input.from, "--to", input.to,
  "--from-data", "old.json", "--to-data", "new.json", "--format", "json",
], { encoding: "utf8", env }));

const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "decision_diff", arguments: {
  purl: input.purl, version: input.version, from: input.from, to: input.to, fromData: "old.json", toData: "new.json",
} } };
const reply = JSON.parse(execFileSync(process.execPath, [bin, "mcp"], { encoding: "utf8", env, input: JSON.stringify(call) + "\\n" }));
const { asOf, dataVersion, ...mcp } = reply.result.structuredContent;

assert.deepEqual(cli, library);
assert.deepEqual(mcp, library);
const { fromDateFromData, toDateFromData, fromDateToData, toDateToData } = library.evaluations;
console.log(JSON.stringify({
  effect: library.effect,
  outcomes: [fromDateFromData, toDateFromData, fromDateToData, toDateToData].map((e) => e.outcome),
}));
`;

describe("packed package reproduces the decision diff offline", () => {
  it("returns one result from decisionDiff(), ebb decision-diff and MCP decision_diff", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-decision-diff-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-decision-diff-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs", repoRoot], { cwd: app, encoding: "utf8" }),
      ) as Record<string, unknown>;
      assert.deepEqual(output, {
        effect: "combined",
        outcomes: ["scheduled", "end-of-life", "scheduled", "scheduled"],
      });

      const manifest = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const report = {
        schemaVersion: "ebb.decision-diff.report.v1",
        runUrl: process.env.GITHUB_RUN_ID ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}` : null,
        commit:
          process.env.GITHUB_SHA ??
          execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(),
        version: manifest.version,
        dataVersion: manifest.version,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          cases: sha256(readFileSync(resolve(repoRoot, "tests/conformance/decision-diff/cases.json"))),
        },
        result: "pass",
      };
      assert.match(report.commit, /^[a-f0-9]{40}$/u);
      console.log(JSON.stringify(report));
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
