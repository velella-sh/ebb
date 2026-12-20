import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import type { UpcomingResult } from "../../src/upcoming.js";
import { packageTarball } from "../package-tarball.js";

test("installed Ebb resolves model shutdowns, successors, and regional calendars", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-ai-models-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const cwd = { cwd: temp, encoding: "utf8" } as const;
  const tarball = packageTarball(resolve("."), temp);
  writeFileSync(join(temp, "package.json"), '{"name":"ebb-model-consumer","private":true,"type":"module"}\n');
  execFileSync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
    cwd,
  );

  const installed = "node_modules/@velella/ebb";
  const bin = `${installed}/dist/src/bin.js`;
  const cli = (...args: string[]) => execFileSync(process.execPath, [bin, ...args], cwd);
  copyFileSync("conformance/fixtures/ai-models/vectors.json", join(temp, "vectors.json"));
  cli(
    "conformance",
    "consumer",
    "--vectors",
    "vectors.json",
    "--report",
    "report.json",
    "--",
    process.execPath,
    `${installed}/dist/conformance/adapters/ebb-js.js`,
  );
  const report = JSON.parse(readFileSync(join(temp, "report.json"), "utf8"));
  assert.deepEqual([report.pass, report.fail, report.skipped], [9, 0, 0]);

  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import assert from "node:assert/strict";
    import { check } from "@velella/ebb";
    const model = check("pkg:generic/openai-api/gpt-5@gpt-5", undefined, { asOf: "2026-12-20" });
    assert.equal(model.status, "end-of-life");
    assert.equal(model.matches[0].date, "2026-12-11");
    assert.equal(model.matches[0].confidence, "confirmed");
    assert.equal(model.matches[0].replacements[0].purl, "pkg:generic/openai-api/gpt-6.2-sol");
    assert.ok(model.matches[0].sources[0].archiveUrl);
    assert.equal(check("pkg:generic/openai-api/gpt-5", "gpt-5+other").status, "ok");
  `,
    ],
    cwd,
  );

  const calendar: UpcomingResult = JSON.parse(
    cli("upcoming", "--ecosystem", "ai-models", "--as-of", "2026-12-20", "--within", "140d", "--json"),
  );
  for (const [purl, deadline, estimated] of [
    ["pkg:generic/openai-api/gpt-4o", "2027-01-14", false],
    ["pkg:generic/anthropic-api/claude-opus-4-5-20251101", "2027-01-22", false],
    ["pkg:generic/gemini-api/gemini-3.1-flash-tts-preview", "2027-01-30", true],
    ["pkg:generic/aws-bedrock/us-east-1/anthropic.claude-sonnet-4-5-20250929-v1:0", "2027-04-08", false],
    ["pkg:generic/aws-bedrock/us-gov-west-1/anthropic.claude-sonnet-4-5-20250929-v1:0", "2027-04-27", false],
  ] as const) {
    const item = calendar.items.find((record) => record.purl === purl);
    assert.equal(item?.deadline, deadline, purl);
    assert.equal(item?.estimated, estimated, purl);
    assert.ok(item?.sources[0]?.archiveUrl, purl);
  }
  assert.ok(!calendar.items.some(({ purl }) => purl === "pkg:generic/openai-api/gpt-5"));
  assert.ok(!calendar.items.some(({ purl }) => purl === "pkg:generic/gemini-api/gemini-4-argon"));
});
