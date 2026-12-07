import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

import { appendReleaseLog, verifyReleaseLog } from "../src/data-release-log.js";
import type { RegistryV2Rule } from "../src/registry.js";
import { renderTideCard, renderTideReport } from "../tools/tide-report.js";

function log(...days: string[]) {
  return verifyReleaseLog(
    days.reduce(
      (text, day) =>
        appendReleaseLog(text, {
          version: day.replaceAll("-", "."),
          createdAt: `${day}T07:00:00Z`,
          contentDigest: `sha256:${"a".repeat(64)}`,
          bundleSha256: `sha256:${"b".repeat(64)}`,
        }),
      "",
    ),
  );
}

function rule(id: string, deadline: string, overrides: Partial<RegistryV2Rule> = {}): RegistryV2Rule {
  return {
    id,
    deadline,
    ecosystem: "npm",
    purl: `pkg:npm/${id}`,
    vers: "vers:npm/*",
    event: "scheduled-end-of-life",
    title: id,
    summary: "Recorded end date.",
    severity: "low",
    sources: [{ title: "Vendor", url: `https://example.com/${id}`, accessedAt: "2028-01-20" }],
    provenance: { observedAt: "2028-01-20", reviewedAt: "2028-01-20", reviewer: "fixture", method: "manual" },
    ...overrides,
  };
}

const slugs = (rules: readonly RegistryV2Rule[]) => new Map(rules.map(({ id }) => [id, id]));

test("the report refuses rules without a signed destination, evidence or an HTTPS source", () => {
  const rules = [rule("february", "2028-02-15")];
  const releaseLog = log("2028-01-01");
  const month = "2028-02";
  assert.throws(
    () => renderTideReport({ month, rules, ruleSlugs: new Map(), releaseLog }),
    /Missing signed rule destination or evidence for february/,
  );
  assert.throws(
    () =>
      renderTideReport({
        month,
        rules: [rule("february", "2028-02-15", { sources: [] })],
        ruleSlugs: slugs(rules),
        releaseLog,
      }),
    /Missing signed rule destination or evidence/,
  );
  const insecure = [
    rule("february", "2028-02-15", {
      sources: [{ title: "Vendor", url: "http://example.com/x", accessedAt: "2028-01-20" }],
    }),
  ];
  assert.throws(
    () => renderTideReport({ month, rules: insecure, ruleSlugs: slugs(insecure), releaseLog }),
    /HTTPS evidence URL/,
  );
});

test("the report explains missing or unavailable comparison snapshots", () => {
  const rules = [rule("march", "2028-03-10")];
  const base = { month: "2028-02", rules, ruleSlugs: slugs(rules) };
  const noRelease = renderTideReport({ ...base, releaseLog: log("2027-11-01") });
  assert.match(noRelease.markdown, /lists no release dated in this period/);
  const missing = renderTideReport({ ...base, releaseLog: log("2027-12-15", "2028-01-27") });
  assert.match(missing.markdown, /requires both signed snapshots/);
  const unchanged = renderTideReport({
    ...base,
    releaseLog: log("2027-12-15", "2028-01-27"),
    baselineRules: rules,
  });
  assert.match(unchanged.markdown, /No new or changed rules\./);
});

test("card highlights truncate long titles and escape Markdown in links", () => {
  const long = `${"Long title ".repeat(8)}ends [soon]`;
  const rules = [rule("long", "2028-02-20", { title: long })];
  const report = renderTideReport({ month: "2028-02", rules, ruleSlugs: slugs(rules), releaseLog: log("2028-01-01") });
  assert.match(report.card.description, /^2028-02-20 .{45}…$/u);
  assert.match(report.markdown, /ends \\\[soon\\\]/);
});

const fakeMizzen = `
const fs = require("fs");
const path = require("path");
const args = process.argv.slice(2);
if (process.env.FAKE_MIZZEN_FAIL) process.exit(2);
const out = args[args.indexOf("--out") + 1];
fs.mkdirSync(path.join(out, "assets", "social"), { recursive: true });
fs.writeFileSync(path.join(out, "assets", "social", "index.png"), "png:" + args[0]);
`;

test("the card renderer stages the site, runs the renderer and copies the image", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "ebb-tide-coverage-"));
  try {
    const tools = join(temporary, "tools");
    await import("node:fs/promises").then(({ mkdir }) => mkdir(join(tools, ".bin"), { recursive: true }));
    const bin = join(tools, ".bin", "mizzen");
    await writeFile(bin, `#!/usr/bin/env node\n${fakeMizzen}`);
    await chmod(bin, 0o755);
    const rules = [rule("march", "2028-03-10")];
    const report = renderTideReport({
      month: "2028-02",
      rules,
      ruleSlugs: slugs(rules),
      releaseLog: log("2028-01-01"),
    });
    const output = join(temporary, "nested", "card.png");
    await renderTideCard(report, tools, output);
    assert.equal(await readFile(output, "utf8"), "png:build");

    process.env.FAKE_MIZZEN_FAIL = "1";
    try {
      await assert.rejects(renderTideCard(report, tools, join(temporary, "again.png")));
    } finally {
      delete process.env.FAKE_MIZZEN_FAIL;
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

function cli(...args: string[]) {
  return spawnSync(process.execPath, [resolve("dist/tools/tide-report.js"), ...args], { encoding: "utf8" });
}

test("the CLI reports missing options, bad months and unreadable signed inputs", async () => {
  assert.match(cli().stderr, /Required options: --month YYYY-MM/);
  const common = ["--bundle", "/missing/bundle.json", "--signature", "/missing/sig", "--data-version", "2028.01.01"];
  const hash = ["--sha256", "b".repeat(64)];
  const bad = cli("--month", "2028-13", ...common, ...hash);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /YYYY-MM format/);
  const unreadable = cli("--month", "2028-02", ...common, ...hash);
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stderr, /ENOENT/);
});

test("the CLI rejects a release log that does not match the supplied bundle", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "ebb-tide-cli-"));
  try {
    await writeFile(join(temporary, "bundle.json"), "{}");
    await writeFile(join(temporary, "release-log.jsonl"), "");
    await writeFile(join(temporary, "release-log.jsonl.sigstore.json"), "{}");
    const result = cli(
      "--month",
      "2028-02",
      "--bundle",
      join(temporary, "bundle.json"),
      "--signature",
      join(temporary, "bundle.json.sigstore.json"),
      "--data-version",
      "2028.01.01",
      "--sha256",
      "b".repeat(64),
    );
    assert.equal(result.status, 1);
    assert.notEqual(result.stderr.trim(), "");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
