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
import { timeline } from "@velella/ebb/timeline";

const root = process.argv[2];
const fixture = "tests/conformance/lifecycle-consequences";
const positive = JSON.parse(readFileSync(join(root, fixture, "positive.json"), "utf8"));
const cases = JSON.parse(readFileSync(join(root, fixture, "cases.json"), "utf8"));
const rules = JSON.parse(readFileSync(join(root, fixture, "rules.json"), "utf8")).rules;

const document = timeline(positive.query.purl, positive.query.version, { asOf: positive.query.asOf });
assert.deepEqual(document, positive);
assert.ok(!document.milestones.some(({ event }) => event === "shutdown"));

const lifecycle = check(positive.query.purl, positive.query.version, { asOf: positive.query.asOf });
const match = lifecycle.matches.find(({ ruleId }) => ruleId === "serverless.aws-lambda.nodejs22.x");
assert.ok(match);
assert.equal(match.event, "scheduled");
assert.equal(match.date, "2027-05-30");
assert.deepEqual(
  match.consequences.milestones.map(({ event }) => event),
  ["deprecation", "creation-block", "update-block"],
);
assert.ok(match.consequences.operations.every(({ evidence }) => evidence.length > 0));

const fixed = cases.cases.map((vector) => {
  const result = timeline(cases.purl, cases.version, { asOf: vector.asOf, rules });
  return {
    id: vector.id,
    statuses: Object.fromEntries(
      result.operations.map(({ operation, scope, status }) => [operation + "/" + scope, status]),
    ),
  };
});

console.log(JSON.stringify({
  check: {
    status: lifecycle.status,
    event: match.event,
    date: match.date,
    events: match.consequences.milestones.map(({ event }) => event),
  },
  schemaVersion: document.schemaVersion,
  operations: document.operations.map(({ operation, scope, status }) => ({ operation, scope, status })),
  fixed,
}));
`;

describe("packed package reproduces the lifecycle-consequences fixture offline", () => {
  it("runs check() and timeline() against the packed candidate and matching data", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "ebb-packed-lifecycle-consequences-"));
    try {
      const tarball = packageTarball(repoRoot, tempRoot);
      const app = join(tempRoot, "app");
      mkdirSync(app, { recursive: true });
      writeFileSync(
        join(app, "package.json"),
        JSON.stringify({
          name: "ebb-lifecycle-consequences-consumer",
          version: "1.0.0",
          private: true,
          type: "module",
        }),
      );
      execFileSync(npmCmd, ["install", "--prefer-offline", "--no-audit", "--no-fund", tarball], {
        cwd: app,
        stdio: "pipe",
      });
      writeFileSync(join(app, "consumer.mjs"), consumer);
      const output = JSON.parse(
        execFileSync(process.execPath, ["consumer.mjs", repoRoot], { cwd: app, encoding: "utf8" }),
      ) as {
        check: { status: string; event: string; date: string; events: string[] };
        schemaVersion: string;
        operations: Array<{ operation: string; scope: string; status: string }>;
        fixed: Array<{ id: string; statuses: Record<string, string> }>;
      };
      const positive = JSON.parse(readFileSync("tests/conformance/lifecycle-consequences/positive.json", "utf8")) as {
        schemaVersion: string;
        operations: Array<{ operation: string; scope: string; status: string }>;
      };
      const cases = JSON.parse(readFileSync("tests/conformance/lifecycle-consequences/cases.json", "utf8")) as {
        cases: Array<{ id: string; statuses: Record<string, string> }>;
      };
      assert.deepEqual(output.check, {
        status: "scheduled",
        event: "scheduled",
        date: "2027-05-30",
        events: ["deprecation", "creation-block", "update-block"],
      });
      assert.equal(output.schemaVersion, positive.schemaVersion);
      assert.deepEqual(
        output.operations,
        positive.operations.map(({ operation, scope, status }) => ({ operation, scope, status })),
      );
      assert.deepEqual(
        output.fixed,
        cases.cases.map(({ id, statuses }) => ({ id, statuses })),
      );
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
