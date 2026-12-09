import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  NPM_SELECTION,
  NPM_LIMIT,
  rankingCheckpoint,
  downloadBatches,
  npmDownloadWeek,
  parseSeed,
  rankDownloads,
  selectionNames,
  validateSelection,
  type NpmSelection,
} from "../../tools/importers/selection/npm-top.js";

test("adds dependencies and ranks official scoped/unscoped downloads with stable ties", () => {
  assert.deepEqual(parseSeed('name,description\nbeta,"A, B"\nAlpha,one\nfoo bar,ignored\n', true), ["alpha", "beta"]);
  const names = selectionNames(["Beta", "alpha"], [{ dependencies: { "@types/node": "^22", beta: "*", gamma: "*" } }]);
  assert.deepEqual(names, ["@types/node", "alpha", "beta", "gamma"]);
  const groups = downloadBatches(names);
  assert.deepEqual(groups, [["alpha", "beta", "gamma"], ["@types/node"]]);
  assert.equal(downloadBatches(Array.from({ length: 205 }, (_, i) => `pkg-${i}`))[0]?.length, 100);
  const window = { start: "2026-11-28", end: "2026-12-04" };
  const row = (name: string, downloads: number) => ({ package: name, downloads, ...window });
  const ranked = rankDownloads(
    [
      { names: groups[0]!, body: JSON.stringify({ gamma: null, beta: row("beta", 10), alpha: row("alpha", 10) }) },
      { names: groups[1]!, body: JSON.stringify(row("@types/node", 20)) },
    ],
    3,
  );
  assert.deepEqual(ranked, {
    window,
    downloadNames: 3,
    packages: [
      { name: "@types/node", rank: 1, weeklyDownloads: 20 },
      { name: "alpha", rank: 2, weeklyDownloads: 10 },
      { name: "beta", rank: 3, weeklyDownloads: 10 },
    ],
  });
  assert.throws(
    () => rankDownloads([{ names: ["alpha"], body: JSON.stringify(row("beta", 10)) }], 1),
    /Invalid npm download/u,
  );
});

test("the 5,000-name selection validator rejects duplicate names and unstably tied rows", () => {
  const selection = {
    seedLists: [{ url: "https://raw.githubusercontent.com/example/repo/rev/seed.json", sha256: "a".repeat(64) }],
    seedNames: 5000,
    namesChecked: 6000,
    downloadNames: 5500,
    requestedAt: "2026-12-05",
    window: { start: "2026-11-28", end: "2026-12-04" },
    packages: Array.from({ length: 5000 }, (_, index) => ({
      name: `package-${String(index).padStart(4, "0")}`,
      rank: index + 1,
      weeklyDownloads: 10,
    })),
  };
  validateSelection(selection, 5000);
  [selection.packages[0]!.name, selection.packages[1]!.name] = [
    selection.packages[1]!.name,
    selection.packages[0]!.name,
  ];
  assert.throws(() => validateSelection(selection, 5000), /Invalid npm selection row/u);
  selection.packages[1]!.name = selection.packages[0]!.name;
  assert.throws(() => validateSelection(selection, 5000), /distinct npm packages/u);
});

test("official 2026-12-05 downloads recorded the same window for scoped and bulk requests", () => {
  const result = rankDownloads(
    [
      {
        names: ["react", "vue"],
        body: '{"react":{"downloads":271342300,"package":"react","start":"2026-11-27","end":"2026-12-03"},"vue":{"downloads":26955297,"package":"vue","start":"2026-11-27","end":"2026-12-03"}}',
      },
      {
        names: ["@types/node"],
        body: '{"downloads":679653302,"start":"2026-11-27","end":"2026-12-03","package":"@types/node"}',
      },
    ],
    3,
  );
  assert.deepEqual(result.window, { start: "2026-11-27", end: "2026-12-03" });
  assert.deepEqual(
    result.packages.map(({ name }) => name),
    ["@types/node", "react", "vue"],
  );
});

test("pins the official week and rejects partial, shortened, or mixed download responses", () => {
  const window = npmDownloadWeek({ start: "2026-11-28", end: "2026-12-04" });
  const alpha = { package: "alpha", downloads: 10, ...window };
  assert.throws(() => npmDownloadWeek({ ...window, end: "2026-12-03" }), /seven-day/u);
  assert.throws(
    () => rankDownloads([{ names: ["alpha", "missing"], body: JSON.stringify({ alpha }) }], 1),
    /Incomplete npm download batch/u,
  );
  assert.throws(
    () =>
      rankDownloads(
        [
          { names: ["alpha"], body: JSON.stringify(alpha) },
          {
            names: ["beta"],
            body: JSON.stringify({ package: "beta", downloads: 20, start: "2026-11-29", end: "2026-12-05" }),
          },
        ],
        2,
      ),
    /window changed/u,
  );
});

test("committed npm-top.json is sorted, unique, and valid at the configured depth", async () => {
  const selection = JSON.parse(await readFile(NPM_SELECTION, "utf8")) as NpmSelection;
  validateSelection(selection);
  assert.equal(selection.packages.length, NPM_LIMIT);
});

test("ranking resumes a pinned week and keeps completed batches across dates", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-npm-ranking-"));
  const names = ["alpha", "beta"];
  const row = { package: "alpha", downloads: 10, start: "2026-12-01", end: "2026-12-07" };
  const make = (body: unknown, fetchedAt = "2026-12-08") => ({ body: JSON.stringify(body), fetchedAt, status: 200 });
  try {
    const first = await rankingCheckpoint(directory, async (url) => {
      if (url === "last-week") return make(row);
      if (url === "alpha") return make(row);
      throw new Error("HTTP 429");
    });
    await first("last-week");
    await first("alpha");
    await assert.rejects(first("beta"), /429/u);
    const second = await rankingCheckpoint(directory, async (url) => {
      assert.equal(url, "beta");
      return make({ ...row, package: "beta" }, "2026-12-09");
    });
    assert.equal((await second("last-week")).fetchedAt, "2026-12-08");
    const result = rankDownloads(
      await Promise.all(
        names.map(async (name) => ({
          names: [name],
          body: (await second(name)).body,
        })),
      ),
      2,
    );
    assert.deepEqual(
      result.packages.map(({ name }) => name),
      names,
    );
    assert.deepEqual(result.window, { start: row.start, end: row.end });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
