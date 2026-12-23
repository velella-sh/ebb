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
import { replacementsFor } from "@velella/ebb";

const observe = (id, category, coordinate, version, target) => {
  const found = replacementsFor("pkg:maven/" + coordinate, version);
  assert.equal(found[0]?.purl, target && "pkg:maven/" + target, id);
  const hops = found[0]?.relocation?.hops ?? [];
  if (target) assert.ok(hops.length && hops.every(({ pom }) => pom.endsWith(".pom")), id);
  return { id, category, hops, stop: found[0]?.relocation?.stop ?? null };
};

console.log(JSON.stringify([
  observe("moved-group", "positive", "org.apache.activemq/artemis-server", "2.50.0", "org.apache.artemis/artemis-server"),
  observe("before-move", "negative", "org.apache.activemq/artemis-server", "2.44.0", undefined),
  observe("moved-version", "positive", "org.hibernate/hibernate-infinispan", "5.6.15.Final", "org.infinispan/infinispan-hibernate-cache-v53"),
  observe("unresolved-property", "uncertain", "io.quarkus/quarkus-resteasy-reactive", "3.15.0", undefined),
]));
`;

describe("packed Maven relocations", () => {
  it("answers replacementsFor() for relocations from the packed candidate", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-maven-relocations-"));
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
        hops: unknown[];
      }[];
      assert.equal(cases.length, 4);
      const runUrl = process.env.GITHUB_RUN_ID
        ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
        : null;
      const { version } = JSON.parse(readFileSync(join(app, "node_modules/@velella/ebb/package.json"), "utf8")) as {
        version: string;
      };
      // The acceptance key records the run, commit, version, digests and result in the CI log.
      console.log(
        `maven-relocations acceptance report: ${JSON.stringify({
          runUrl,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
          version,
          artifactDigests: { tarball: sha256(tarball), registry: sha256("registry/java.json") },
          cases,
          result: "pass",
        })}`,
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
