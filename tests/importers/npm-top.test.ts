import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  NPM_SELECTION,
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
  validateSelection(selection);
  [selection.packages[0]!.name, selection.packages[1]!.name] = [
    selection.packages[1]!.name,
    selection.packages[0]!.name,
  ];
  assert.throws(() => validateSelection(selection), /Invalid npm selection row/u);
  selection.packages[1]!.name = selection.packages[0]!.name;
  assert.throws(() => validateSelection(selection), /distinct npm packages/u);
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

test("committed npm-top.json is sorted, unique, and valid up to 5,000 entries", async () => {
  const selection = JSON.parse(await readFile(NPM_SELECTION, "utf8")) as NpmSelection;
  validateSelection(selection);
  assert.ok(selection.packages.length <= 5000);
});
