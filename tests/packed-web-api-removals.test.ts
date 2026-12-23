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
import { rulesFor } from "@velella/ebb";

const observe = (id, category, browser, symbol, events) => {
  const rules = rulesFor("pkg:generic/web-api/" + browser + "/window/symbol/" + symbol);
  assert.deepEqual(rules.map(({ event, vers }) => event + " " + vers), events, id);
  return { id, category, sources: rules.flatMap(({ sources }) => sources.map(({ url }) => url)) };
};

console.log(JSON.stringify([
  observe("removed-in-firefox", "positive", "firefox", "MutationEvent", ["removed vers:intdot/>=140"]),
  observe("no-chrome-evidence", "negative", "chrome", "MutationEvent", []),
  observe("announced-only", "uncertain", "chrome", "NavigateEvent.restoreScroll", ["deprecated vers:intdot/>=105"]),
]));
`;

describe("packed web API removals", () => {
  it("answers rulesFor() from the packed candidate", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-web-api-removals-"));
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
        `web-api-removals acceptance report: ${JSON.stringify({
          runUrl,
          commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
          version,
          artifactDigests: {
            tarball: sha256(tarball),
            coverage: sha256("metrics/coverage/web-api-removals.json"),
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
