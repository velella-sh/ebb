import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { endoflifeOverlap } from "../../tools/coverage/eoldate-overlap.js";
import { archiveWeeks, type CoverageWeek, loadWeeks } from "../../tools/coverage/history.js";
import { buildCoverage, renderCoverage } from "../../tools/coverage/report.js";
import { asOf, dataVersion, newSource, oldSource, rule } from "./fixture.js";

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
  await writeFile(join(bin, "jq"), "#!/usr/bin/env bash\ncat\n", { mode: 0o755 });
  await writeFile(
    join(bin, "gh"),
    `#!/usr/bin/env bash
case "$*" in
  *issues*) echo '[]' ;;
  *actions/artifacts*) echo 42; test "$GH_FAILURE" != list ;;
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
    const result = spawnSync("bash", ["tools/coverage/prepare-inputs.sh", inputs, ...flags], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: bin + delimiter + process.env.PATH,
        GH_TOKEN: "fixture",
        GITHUB_REPOSITORY: "test/ebb",
        GH_FAILURE: mode,
      },
    });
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
