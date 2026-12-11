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

test("the tide CLI selects a month and compares it with the preceding signed snapshot", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-tide-comparison-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const logs = log("2027-12-15", "2028-01-27");
  const previous = rule("march", "2028-03-10");
  const current = rule("march", "2028-03-20");
  const preload = `
import { registerHooks, syncBuiltinESMExports } from "node:module";
import childProcess from "node:child_process";
const exec = childProcess.execFileSync;
childProcess.execFileSync = (command, args, options) => {
  if (command !== "gh") return exec(command, args, options);
  if (args[1] !== "download" || args[2] !== "data-v2027.12.15") throw new Error("Unexpected release request");
  return Buffer.alloc(0);
};
syncBuiltinESMExports();
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/site-data/releases.js")) return {
      format: "module", shortCircuit: true,
      source: "export async function readSiteReleaseLog() { return JSON.parse(process.env.EBB_TIDE_TEST_FIXTURES).logs; }",
    };
    if (url.endsWith("/site-data/release.js")) return {
      format: "module", shortCircuit: true,
      source: \`
        export async function readSiteRelease({version}) {
          const { previous, current } = JSON.parse(process.env.EBB_TIDE_TEST_FIXTURES);
          return [version === "2027.12.15" ? previous : current];
        }
      \`,
    };
    return nextLoad(url, context);
  },
});`;
  const run = (month: string, ...args: string[]) =>
    spawnSync(
      process.execPath,
      [
        "--import",
        `data:text/javascript,${encodeURIComponent(preload)}`,
        resolve("dist/tools/tide-report.js"),
        "--month",
        month,
        "--data-version",
        "2028.01.27",
        "--bundle",
        join(dir, "bundle.json"),
        "--signature",
        join(dir, "bundle.sig"),
        "--sha256",
        "b".repeat(64),
        ...args,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, EBB_TIDE_TEST_FIXTURES: JSON.stringify({ logs, previous, current }) },
      },
    );
  const result = run("2028-02", "--release-repository", "fixture/example");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /2028\.01\.27/u);
  assert.match(result.stdout, /2028-03-20/u);
  assert.match(result.stdout, /2027\.12\.15/u);
  const tooEarly = run("2027-12");
  assert.equal(tooEarly.status, 1);
  assert.match(tooEarly.stderr, /snapshot dated on or before/u);
  const noBaseline = run("2028-01", "--previous-bundle", join(dir, "previous.json"));
  assert.equal(noBaseline.status, 1);
  assert.match(noBaseline.stderr, /two snapshots that bound the previous month/u);
});
