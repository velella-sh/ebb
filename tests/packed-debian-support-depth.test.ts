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

const consumer = `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { check } from "@velella/ebb";

const root = process.argv[2];
const cases = JSON.parse(
  readFileSync(join(root, "tests/importers/recordings/debian-support-depth/cases.json"), "utf8"),
).cases;
let snapshot;
const observations = cases.map((item) => {
  const result = check(item.purl, item.version, { asOf: item.asOf, context: item.context });
  assert.ok(result.supportContext, item.id);
  snapshot ??= result.supportContext.snapshot;
  const layer = result.supportContext.layers.find((entry) => entry.layer === "distribution");
  assert.ok(layer, item.id);
  assert.equal(layer.status, item.status, item.id);
  const claims = [...layer.claims].sort();
  assert.deepEqual(claims, [...item.claims].sort(), item.id);
  if (item.claims.length > 0) {
    assert.ok(
      layer.sources.some(
        (source) =>
          source.archiveUrl?.includes("/blob/4cab597e1ec950561905b97cf29b73e1ebb5e6f8/") &&
          source.pointer?.startsWith("/lines/"),
        item.id + " needs archived exception row evidence",
      ),
    );
    assert.ok(
      layer.sources.every(
        (source) => source.url.startsWith("https://") && /^\\d{4}-\\d{2}-\\d{2}$/.test(source.accessedAt),
      ),
      item.id + " needs dated public sources",
    );
  }
  return {
    id: item.id,
    status: layer.status,
    claims,
    sources: [...new Set(layer.sources.flatMap((source) => [source.url, ...(source.archiveUrl ? [source.archiveUrl] : [])]))],
    result: "pass",
  };
});
console.log(JSON.stringify({ snapshot, cases: observations }));
`;

describe("packed Debian support depth", () => {
  it("runs check(purl, version, { context }) against the clean packed candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-debian-support-depth-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({ name: "ebb-debian-support-depth-consumer", version: "1.0.0", private: true, type: "module" }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      const manifest = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs", repoRoot], { cwd: app, encoding: "utf8" }),
      ) as {
        snapshot: { source: string; version: string | null; contentDigest: string | null };
        cases: { id: string; status: string; claims: string[]; sources: string[]; result: string }[];
      };
      assert.equal(output.snapshot.source, "bundled");
      assert.equal(output.snapshot.version, manifest.version);
      assert.equal(output.cases.length, 25);
      assert.ok(output.cases.every(({ result }) => result === "pass"));
      assert.ok(output.cases.some(({ status }) => status === "unknown"));
      assert.ok(output.cases.some(({ status }) => status === "end-of-life"));
      assert.ok(output.cases.some(({ status }) => status === "unsupported"));
      assert.ok(output.cases.some(({ status }) => status === "supported"));
      assert.ok(output.cases.some(({ claims }) => claims.includes("distro.debian.bullseye.chromium.ended-2024-01-23")));

      const repository = process.env.GITHUB_REPOSITORY ?? "velella-sh/ebb";
      const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${server}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const commit =
        process.env.GITHUB_SHA ??
        execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
      const report = {
        schemaVersion: "ebb.debian-support-depth.report.v1",
        runUrl,
        commit,
        version: manifest.version,
        dataVersion: manifest.version,
        snapshot: output.snapshot,
        artifactDigests: {
          tarball: sha256(readFileSync(tarball)),
          distroRegistry: sha256(readFileSync(resolve(repoRoot, "registry/distro.json"))),
          coverage: sha256(readFileSync(resolve(repoRoot, "metrics/coverage/debian-support-depth.json"))),
          recording: sha256(
            readFileSync(resolve(repoRoot, "tests/importers/recordings/debian-support-depth/recording.json")),
          ),
          selection: sha256(readFileSync(resolve(repoRoot, "tools/importers/selection/debian-support-depth.json"))),
        },
        cases: output.cases,
        result: "pass",
      };
      const reportPath = join(tempRoot, "debian-support-depth-report.json");
      writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
      const written = JSON.parse(readFileSync(reportPath, "utf8")) as typeof report;
      assert.equal(written.result, "pass");
      assert.equal(written.version, manifest.version);
      assert.equal(written.dataVersion, manifest.version);
      assert.match(written.commit, /^[a-f0-9]{40}$/u);
      for (const digest of Object.values(written.artifactDigests)) assert.match(digest, /^[a-f0-9]{64}$/u);
      assert.ok(written.cases.every(({ result }) => result === "pass"));
      console.log(`debian-support-depth acceptance report: ${JSON.stringify(written)}`);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
