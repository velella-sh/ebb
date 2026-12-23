import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile, copyFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { test } from "node:test";
import { endoflifeOverlap } from "../../tools/coverage/eoldate-overlap.js";
import { archiveWeeks, type CoverageWeek, loadWeeks } from "../../tools/coverage/history.js";
import { buildCoverage, renderCoverage } from "../../tools/coverage/report.js";
import { asOf, dataVersion, newSource, oldSource, rule } from "./fixture.js";
import { createHash } from "node:crypto";

const args = {
  asOf,
  dataVersion,
  bundleSha256: "a".repeat(64),
  checkout: "b".repeat(40),
  lockSha256: "c".repeat(64),
  sourceLock: {
    [oldSource]: {
      checkedAt: "2026-11-27",
      status: "ok" as const,
      archiveUrl: "https://archive.example/copy",
      archivedAt: "2026-11-27",
    },
    [newSource]: { checkedAt: "2026-11-29", status: "unreachable" as const },
  },
  runtimes: [],
  freshness: { nodejs: 365, other: 365 },
  rules: [
    rule("first"),
    rule("second", {
      event: "deprecated",
      confidence: "tentative",
      deadline: "2026-11-27",
      sources: [{ title: "Later observation", url: newSource }],
    }),
    rule("third", { ecosystem: "other" }),
  ],
};

test("deterministic report metrics use unique components and sources, dated observations and review denominators", () => {
  const report = buildCoverage(args);
  assert.deepEqual(report.totals, {
    components: 1,
    rules: 3,
    byEvent: { deprecated: 1, "scheduled-end-of-life": 2 },
    futureDated: 2,
    byConfidence: { confirmed: 2, tentative: 1 },
    medianReviewDays: 27,
    reviewsWithDates: 3,
    sources: 2,
    bySourceStatus: { ok: 1, unknown: 1 },
    archivedSources: 1,
  });
  assert.deepEqual(
    report.ecosystems.map(({ ecosystem, sources }) => [ecosystem, sources]),
    [
      ["nodejs", 2],
      ["other", 1],
    ],
  );
  assert.equal(report.headline.week, "2026-11-23");
  assert.equal(report.headline.requestsAvailable, false);
  assert.equal(JSON.stringify(report), JSON.stringify(buildCoverage({ ...args, rules: [...args.rules].reverse() })));
  const body = renderCoverage(report, [report.headline]);
  assert.match(body, /3 rules · 1 components · 0 recorded gaps/u);
  assert.match(body, /Archived evidence was recorded for 1 of them/u);
  assert.equal(body, renderCoverage(buildCoverage(args), [report.headline]));
});

test("append-only history carries two fixture weeks without replacing the first captured week", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-coverage-history-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const report = buildCoverage(args);
  const previous: CoverageWeek = { ...report.headline, week: "2026-11-16", asOf: "2026-11-19", rules: 2, gaps: 1 };
  const earlierFile = join(directory, "2026-11-16.json");
  await writeFile(earlierFile, JSON.stringify(previous, null, 2) + "\n");
  const original = await readFile(earlierFile);
  const weeks = await archiveWeeks(directory, await loadWeeks([directory]), report.headline);
  assert.deepEqual(
    weeks.map(({ week }) => week),
    ["2026-11-16", "2026-11-23"],
  );
  assert.deepEqual(await readFile(earlierFile), original);
  const body = renderCoverage(report, weeks);
  assert.match(body, /2026-11-16 \| 2026.11.11 \| 2 \| 1 \| 1/u);
  assert.match(body, /2026-11-23 \| 2026.11.11 \| 3 \| 1 \| 0/u);
  const repeated = await archiveWeeks(directory, await loadWeeks([directory]), { ...report.headline, gaps: 9 });
  assert.equal(repeated.at(-1)?.gaps, 0);
});

test("Pages may use checked-in history when archive retrieval fails, while weekly publication stops", {
  skip: process.platform === "win32",
}, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-coverage-inputs-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const bin = join(directory, "bin");
  await mkdir(bin);
  await writeFile(
    join(bin, "gh"),
    `#!/usr/bin/env bash
case "$*" in
  *issues*) echo '[]' ;;
  *actions/artifacts*) echo '[{"artifacts":[{"id":1,"expired":false,"workflow_run":{"id":42,"head_branch":"main"}}]}]'; test "$GH_FAILURE" != list ;;
  "run download 42"*) echo snapshot > "$9/2026-11-23.json"; test "$GH_FAILURE" != download ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o755 },
  );

  for (const [mode, flags, expectedStatus] of [
    ["list", [], 0],
    ["list", ["--require-history"], 1],
    ["download", [], 0],
    ["download", ["--require-history"], 1],
    ["success", ["--require-history"], 0],
  ] as const) {
    const inputs = await mkdtemp(join(directory, "inputs-"));
    const result = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "tools/coverage/prepare-inputs.ts", inputs, ...flags],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: bin + delimiter + process.env.PATH,
          GH_TOKEN: "fixture",
          GITHUB_REPOSITORY: "test/ebb",
          GH_FAILURE: mode,
        },
      },
    );
    assert.equal(result.status, expectedStatus, result.stdout + result.stderr);
    if (mode === "success") {
      assert.equal(await readFile(join(inputs, "prior", "2026-11-23.json"), "utf8"), "snapshot\n");
    } else {
      assert.deepEqual(await readdir(inputs), ["requests.json"], "discard incomplete history");
    }
  }
});

test("coverage renders the recorded endoflife.date overlap and counts distinct products per type", async () => {
  const snapshot = JSON.parse(await readFile("tests/fixtures/endoflife-full/products.json", "utf8"));
  const cpe: string[] = [];
  const checkedAt = "2026-12-05";
  const aliases = [
    { purl: "pkg:docker/library/node", endoflife: "nodejs", source: "https://endoflife.date/nodejs", cpe, checkedAt },
    { purl: "pkg:generic/python", endoflife: "python", source: "https://endoflife.date/python", cpe, checkedAt },
    { purl: "pkg:generic/other", endoflife: "kotlin", source: "https://endoflife.date/kotlin", cpe, checkedAt },
  ];
  snapshot.checkedAt = checkedAt;
  const overlap = endoflifeOverlap(snapshot, aliases, aliases.slice(0, 2));
  assert.deepEqual(overlap, { checkedAt, total: 5, mapped: 2, unmapped: { docker: 2, github: 1 } });
  const body = renderCoverage(buildCoverage({ ...args, overlap }), []);
  assert.match(body, /Ebb maps \*\*2 of 5\*\* endoflife\.date products with a published PURL\./u);
  assert.match(body, /The response was recorded on 2026-12-05\./u);
  assert.match(body, /\| PURL type \| Unmapped products \|\n\| --- \| ---: \|\n\| docker \| 2 \|\n\| github \| 1 \|/u);
  assert.match(body, /Products without a published PURL cannot be mapped\./u);
});

const script = resolve("dist/tools/coverage/report.js");
const checkout = "a".repeat(40);

const cli = (args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

test("the CLI refuses incomplete or malformed arguments before reading any data", () => {
  const complete = [
    "--as-of",
    asOf,
    "--data-version",
    dataVersion,
    "--sha256",
    "0".repeat(64),
    "--bundle",
    "bundle.json",
    "--signature",
    "bundle.sig",
    "--checkout",
    checkout,
    "--out",
    "out",
  ];
  const without = (flag: string) => {
    const index = complete.indexOf(flag);
    return complete.filter((_, position) => position !== index && position !== index + 1);
  };
  const swapped = (flag: string, value: string) => complete.map((item, i) => (complete[i - 1] === flag ? value : item));
  for (const args of [
    [],
    without("--as-of"),
    without("--data-version"),
    without("--sha256"),
    without("--bundle"),
    without("--signature"),
    without("--checkout"),
    without("--out"),
    swapped("--as-of", "tomorrow"),
    swapped("--checkout", "not-a-commit"),
  ]) {
    const result = cli(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /Expected --as-of YYYY-MM-DD --data-version VERSION/u);
  }
});

test("the CLI rejects a bundle whose digest differs from the pinned SHA-256", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-report-cli-"));
  try {
    await writeFile(join(dir, "bundle.json"), "{}");
    await writeFile(join(dir, "bundle.sig"), "signature");
    for (const file of ["release-log.jsonl", "release-log.jsonl.sigstore.json"]) {
      await copyFile(join("conformance/fixtures/distribution", file), join(dir, file));
    }
    const result = cli([
      "--as-of",
      "2026-12-05",
      "--data-version",
      "2026.12.04",
      "--sha256",
      "b266115299683b67090d812e0900f1bf98e3c093f082723d7d2c61758974a2c9",
      "--bundle",
      join(dir, "bundle.json"),
      "--signature",
      join(dir, "bundle.sig"),
      "--checkout",
      checkout,
      "--out",
      join(dir, "out"),
    ]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Site data release SHA-256 mismatch/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the CLI projects verified inputs into artifacts and rejects malformed issue snapshots", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-report-projection-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bundle = JSON.stringify({
    files: { "registry/nodejs.json": { ecosystem: "nodejs", rules: [rule("node.fixture")] } },
  });
  const bundlePath = join(dir, "bundle.json");
  const requestPath = join(dir, "requests.json");
  const preload = join(dir, "verified-fixture.mjs");
  const out = join(dir, "out");
  await Promise.all([
    writeFile(bundlePath, bundle),
    writeFile(
      requestPath,
      JSON.stringify([
        { number: 1, title: "Track example runtime", body: "### Package URL (purl)\n\npkg:generic/example-runtime\n" },
      ]),
    ),
    writeFile(
      preload,
      `import { registerHooks } from "node:module";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("/site-data/release.js")) {
      return { format: "module", shortCircuit: true,
        source: 'import { readFile } from "node:fs/promises"; export async function readSiteRelease({ bundlePath }) { return JSON.parse(await readFile(bundlePath, "utf8")).files["registry/nodejs.json"].rules; }' };
    }
    if (url.endsWith("/site-data/releases.js")) {
      return { format: "module", shortCircuit: true,
        source: 'export async function readSiteReleaseLog() { return [{ createdAt: "2026-11-11T00:00:00Z" }]; }' };
    }
    return nextLoad(url, context);
  },
});
`,
    ),
  ]);
  const run = () =>
    spawnSync(
      process.execPath,
      [
        "--import",
        preload,
        script,
        "--as-of",
        asOf,
        "--data-version",
        dataVersion,
        "--sha256",
        createHash("sha256").update(bundle).digest("hex"),
        "--bundle",
        bundlePath,
        "--signature",
        join(dir, "fixture.sig"),
        "--checkout",
        checkout,
        "--requests",
        requestPath,
        "--out",
        out,
      ],
      { encoding: "utf8" },
    );
  const passed = run();
  assert.equal(passed.status, 0, passed.stderr);
  const report = JSON.parse(await readFile(join(out, "coverage-report.json"), "utf8"));
  assert.equal(report.headline.rules, 1);
  assert.equal(report.headline.requestsAvailable, true);
  assert.equal(report.inputs.checkout, checkout);
  assert.match(await readFile(join(out, "coverage-report.md"), "utf8"), /1 rules · 1 components/u);
  assert.match(await readFile(join(out, "gaps.md"), "utf8"), /Track example runtime/u);
  assert.match(await readFile(join(out, "coverage-card.svg"), "utf8"), /<svg/u);

  await writeFile(requestPath, JSON.stringify([{ number: 0, title: "Invalid", body: null }]));
  const rejected = run();
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /Invalid new-product issue snapshot/u);
});

const baseInputs = {
  asOf,
  dataVersion,
  bundleSha256: "1".repeat(64),
  checkout,
  lockSha256: "2".repeat(64),
  runtimes: [],
  freshness: { nodejs: 90 },
};

test("coverage summaries handle missing sources, future reviews and archived evidence", () => {
  const withArchive = rule("archived", {
    deadline: "2020-01-01",
    sources: [{ title: "Vendor", url: "https://vendor.example.com/a", archiveUrl: "https://archive.example/a" }],
  });
  const lockedArchive = rule("locked", {
    ecosystem: "python",
    purl: "pkg:generic/python",
    deadline: "2999-01-01",
    sources: [{ title: "Vendor", url: "https://vendor.example.com/b" }],
    provenance: { observedAt: "2025-10-01", reviewedAt: "2999-01-01", reviewer: "fixture", method: "manual" },
  });
  const report = buildCoverage({
    ...baseInputs,
    rules: [withArchive, lockedArchive],
    sourceLock: {
      "https://vendor.example.com/b": {
        checkedAt: "2026-11-01",
        status: "ok",
        archiveUrl: "https://archive.example/b",
      },
      "https://vendor.example.com/a": { checkedAt: "2999-01-01", status: "unreachable" },
    },
    requests: [],
  });
  assert.equal(report.totals.rules, 2);
  assert.equal(report.totals.archivedSources, 2);
  assert.equal(report.totals.futureDated, 1);
  assert.equal(report.totals.reviewsWithDates, 1);
  assert.deepEqual(report.totals.bySourceStatus, { ok: 1, unknown: 1 });
  assert.deepEqual(
    report.ecosystems.map((row) => row.ecosystem),
    ["nodejs", "python"],
  );
  const markdown = renderCoverage(report, [report.headline]);
  assert.match(markdown, /Open product requests were unavailable|recorded gaps/u);
  assert.match(markdown, /\| python \| 1 \| 1 \|/u);
});

test("the median review age averages the middle pair for an even number of dated reviews", () => {
  const dated = (id: string, reviewedAt: string) =>
    rule(id, { provenance: { observedAt: "2025-10-01", reviewedAt, reviewer: "fixture", method: "manual" } });
  const report = buildCoverage({
    ...baseInputs,
    rules: [dated("a", "2026-11-26"), dated("b", "2026-11-24"), dated("c", "2026-11-18"), dated("d", "2026-11-08")],
    sourceLock: {},
  });
  assert.equal(report.totals.medianReviewDays, (4 + 10) / 2);
  const empty = buildCoverage({ ...baseInputs, rules: [], sourceLock: {} });
  assert.equal(empty.totals.medianReviewDays, null);
});
