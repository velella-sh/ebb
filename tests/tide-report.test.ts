import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, test } from "node:test";
import { parse } from "yaml";
import { appendReleaseLog, verifyReleaseLog } from "../src/data-release-log.js";
import { type RegistryV2Rule } from "../src/registry.js";
import { publishTideDiscussion } from "../tools/docs/tide-discussion.js";
import { renderTideCard, renderTideReport } from "../tools/docs/tide-report.js";

function log(...days: string[]) {
  return verifyReleaseLog(
    days.reduce(
      (text, day) =>
        appendReleaseLog(text, {
          version: day.replaceAll("-", "."),
          createdAt: day + "T07:00:00Z",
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
    sources: [{ title: "Vendor calendar", url: `https://example.com/releases/${id}`, accessedAt: "2028-01-20" }],
    provenance: { observedAt: "2028-01-20", reviewedAt: "2028-01-20", reviewer: "fixture", method: "manual" },
    ...overrides,
  };
}

const current = [
  rule("february", "2028-02-29", { title: "February [month only]", "x-test": { endOfLifeMonth: "2028-02" } }),
  rule("changed", "2028-03-01"),
  rule("last-day", "2028-05-01"),
  rule("past-window", "2028-05-02"),
  rule("estimated", "2028-02-03", { "x-estimated": {}, confidence: "tentative", confidenceNote: "Fixture estimate." }),
  rule("last-month", "2028-01-31", { event: "end-of-life" }),
  rule("later-observation", "2028-02-07", {
    provenance: { observedAt: "2028-02-02", reviewedAt: "2028-02-02", reviewer: "fixture", method: "manual" },
  }),
];
const example = {
  month: "2028-02",
  rules: current,
  ruleSlugs: new Map(current.map(({ id }) => [id, id])),
  releaseLog: log("2027-12-15", "2028-01-27"),
  baselineRules: [rule("changed", "2028-03-02")],
};

test("one month, 90-day UTC boundaries and prior events stay separate from estimates and signed changes", () => {
  const report = renderTideReport(example);
  const body = report.markdown;
  assert.match(body, /^<!-- ebb-tide-report:2028-02 -->\n# Tide report — February 2028/u);
  assert.match(body, /As of 2028-02-01 UTC/u);
  const [, month = "", next = "", predicted = "", previous = ""] = body.split(/^## /mu);
  assert.match(
    month,
    /- 2028-02 — \[February \\\[month only\\\]\]\(<https:\/\/velella\.sh\/ebb\/rules\/february\/>\)/u,
  );
  assert.match(month, /\[Vendor calendar\]\(<https:\/\/example\.com\/releases\/february>\)/u);
  assert.doesNotMatch(month + next, /\/rules\/estimated\//u);
  assert.match(next, /through 2028-05-01 UTC/u);
  assert.match(next, /- 2028-05-01 —/u);
  assert.doesNotMatch(next, /past-window|\/rules\/february\//u);
  assert.match(predicted, /2028-02-03 \(estimate, rule confidence tentative\)/u);
  assert.match(previous, /Signed comparison 2027\.12\.15 → 2028\.01\.27/u);
  assert.match(previous, /- Added — \[February/u);
  assert.match(previous, /- Changed — \[changed/u);
  assert.match(previous, /- 2028-01-31 — \[last-month/u);
  assert.doesNotMatch(body, /later-observation/u);
  assert.deepEqual(renderTideReport({ ...example, rules: [...current].reverse() }), report);
  assert.deepEqual(report.card, {
    title: "Tide report — February 2028",
    description: "2028-02 February [month only] · 2028-03-01 changed · 2028-05-01 last-day",
  });
});

test("a same-day data release does not replace the previous month's signed comparison", () => {
  const historical = renderTideReport({
    ...example,
    releaseLog: log("2027-12-15", "2028-01-27", "2028-02-01", "2028-02-07"),
    previousMonthRules: [rule("changed", "2028-03-01")],
  });
  assert.match(historical.markdown, /Signed data \[2028\.02\.01\]/u);
  assert.match(historical.markdown, /Signed comparison 2027\.12\.15 → 2028\.01\.27/u);
  const changes = historical.markdown.split("## New and changed rules last month")[1];
  assert.ok(changes);
  assert.match(changes, /- Changed — \[changed/u);
  assert.doesNotMatch(changes, /- Added — \[February/u);
});

test("reruns keep one Discussion, skip unchanged Markdown and update changed content in place", () => {
  const report = renderTideReport(example);
  const url = "https://github.com/velella-sh/ebb/discussions/42";
  let saved: { id: string; url: string; title: string; body: string } | undefined;
  const calls: string[] = [];
  function github(query: string, variables: Record<string, string | null>) {
    if (query.includes("discussionCategory")) return { repository: { id: "ebb", discussionCategory: { id: "news" } } };
    if (query.includes("discussions(")) {
      return {
        repository: {
          discussions:
            variables.after === null
              ? { nodes: [], pageInfo: { hasNextPage: true, endCursor: "first" } }
              : { nodes: saved ? [saved] : [], pageInfo: { hasNextPage: false, endCursor: null } },
        },
      };
    }
    const { title, body } = variables;
    assert.ok(title && body);
    if (query.includes("createDiscussion")) {
      assert.equal(variables.categoryId, "news");
      calls.push("create");
      saved = { id: "tide", url, title, body };
      return { createDiscussion: { discussion: saved } };
    }
    assert.ok(query.includes("updateDiscussion"));
    assert.equal(variables.id, saved?.id);
    calls.push("update");
    saved = { id: "tide", url, title, body };
    return { updateDiscussion: { discussion: saved } };
  }
  const query = <T>(query: string, variables: Record<string, string | null>) => github(query, variables) as T;
  const publish = (body: string) => publishTideDiscussion(query, "velella-sh/ebb", report.month, body);
  assert.equal(publish(report.markdown), url);
  assert.equal(publish(report.markdown), url);
  assert.deepEqual(calls, ["create"]);
  assert.equal(publish(report.markdown + "\nUpdated evidence.\n"), url);
  assert.deepEqual(calls, ["create", "update"]);

  assert.ok(saved);
  saved.body = "An unrelated post uses the same title.";
  assert.throws(() => publish(report.markdown), /without the report marker/u);
  assert.throws(() => publish(report.markdown.replace(report.month, "2028-03")), /requested month/u);
  assert.deepEqual(calls, ["create", "update"]);
});

test("empty periods explain absent deadlines, estimates and comparisons", () => {
  const input = { month: "2028-02", rules: [], ruleSlugs: new Map(), releaseLog: log("2028-01-01") };
  const report = renderTideReport(input);
  assert.match(report.markdown, /No announced deadlines this month/u);
  assert.match(report.markdown, /No additional announced deadlines in this window/u);
  assert.match(report.markdown, /no estimated deadlines/u);
  assert.match(report.markdown, /no earlier baseline/u);
  assert.match(report.markdown, /No announced deadlines recorded in this window/u);
  assert.equal(report.card.description, "No announced deadlines in this window.");
  assert.throws(() => renderTideReport({ ...input, month: "2028-00" }), /YYYY-MM/u);
  assert.throws(() => renderTideReport({ ...input, month: "2027-12" }), /dated on or before/u);
});

const tools = process.env.EBB_SITE_TOOLS;
test("the pinned native renderer produces the same 1200×630 card on two dry renders", { skip: !tools }, async (t) => {
  assert.ok(tools);
  const temporary = await mkdtemp(join(tmpdir(), "ebb-tide-test-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const report = renderTideReport(example);
  const one = join(temporary, "one.png");
  const two = join(temporary, "two.png");
  await renderTideCard(report, tools, one);
  await renderTideCard(report, tools, two);
  const png = await readFile(one);
  assert.deepEqual(png, await readFile(two));
  assert.equal(
    createHash("sha256").update(png).digest("hex"),
    "281ae98e5bf40b59e38013da10b1fb9fc83b7100b7d3ec4843def1ea2e55eeed",
  );
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});

test("preview period is stable on rerun and selects only the first scheduled Monday", {
  skip: process.platform === "win32",
}, async (t) => {
  const workflow = parse(await readFile(".github/workflows/tide-report.yml", "utf8"));
  assert.deepEqual(workflow.on.schedule, [{ cron: "17 7 * * 1" }]);
  assert.deepEqual(workflow.permissions, {});
  assert.deepEqual(workflow.jobs.preview.permissions, { contents: "read" });
  assert.deepEqual(workflow.jobs.publish.permissions, { contents: "read", discussions: "write" });
  assert.deepEqual(workflow.jobs["publication-failure"].permissions, { issues: "write" });
  assert.deepEqual(workflow.jobs.publish.concurrency, {
    group: "tide-discussion-${{ needs.period.outputs.month }}",
    "cancel-in-progress": false,
  });
  assert.equal(workflow.on.workflow_dispatch.inputs.publish.default, false);
  const upload = workflow.jobs.preview.steps.find(({ uses }: { uses?: string }) =>
    uses?.startsWith("actions/upload-artifact@"),
  );
  assert.equal(upload.with.overwrite, true);

  const temporary = await mkdtemp(join(tmpdir(), "ebb-tide-period-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const output = join(temporary, "output");
  const script = `gh() { echo 2028-02-07T07:17:00Z; }; date() { case "$4" in +%d) printf '%s\\n' "$DAY";; +%Y-%m) echo 2028-02;; esac; }\n${workflow.jobs.period.steps[0].run}`;
  async function run(day: string, event: string, requested = "", publish = "false", monthly = "false") {
    await writeFile(output, "");
    const result = spawnSync("bash", ["-e", "-c", script], {
      encoding: "utf8",
      env: {
        GITHUB_EVENT_NAME: event,
        GITHUB_OUTPUT: output,
        REQUESTED_MONTH: requested,
        REQUESTED_PUBLISH: publish,
        MONTHLY_PUBLISH: monthly,
        DAY: day,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return readFile(output, "utf8");
  }
  assert.equal(await run("07", "schedule"), "enabled=true\nmonth=2028-02\npublish=false\n");
  assert.equal(await run("07", "schedule"), "enabled=true\nmonth=2028-02\npublish=false\n");
  assert.equal(await run("14", "schedule"), "enabled=false\n");
  assert.equal(await run("14", "workflow_dispatch", "2028-03"), "enabled=true\nmonth=2028-03\npublish=false\n");
  assert.equal(await run("14", "workflow_dispatch", "2028-03", "true"), "enabled=true\nmonth=2028-03\npublish=true\n");
  assert.equal(await run("07", "schedule", "", "false", "true"), "enabled=true\nmonth=2028-02\npublish=true\n");
  assert.equal(await run("07", "pull_request", "", "true", "true"), "enabled=true\nmonth=2028-02\npublish=false\n");
});

describe("tide report scenarios", () => {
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
    const report = renderTideReport({
      month: "2028-02",
      rules,
      ruleSlugs: slugs(rules),
      releaseLog: log("2028-01-01"),
    });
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
    return spawnSync(process.execPath, [resolve("dist/tools/docs/tide-report.js"), ...args], { encoding: "utf8" });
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
          resolve("dist/tools/docs/tide-report.js"),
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
});
