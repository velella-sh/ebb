import assert from "node:assert/strict";
import { test } from "node:test";
import { snapshot } from "../../tools/coverage/top-lists.js";
import { PYPI_TOP_COUNT, readPypiSelection } from "../../tools/importers/selection/pypi-top.js";

test("normalizes names and keeps the first distinct projects in their snapshot order", () => {
  const ranking = snapshot(
    "pypi",
    JSON.stringify({
      rows: ["Zope.Interface_X", "ZOPE_INTERFACE...X", "A", "B"].map((project) => ({ project, status: "unused" })),
    }),
    "https://example.com/pypi.json",
    "2026-12-01",
    "2026-12-05",
    2,
  );
  assert.deepEqual(ranking.packages, [
    { name: "zope-interface-x", rank: 1 },
    { name: "a", rank: 2 },
  ]);
});

test("pins 15,000 distinct ranked names and the source digest", async () => {
  const selection = await readPypiSelection();
  assert.equal(PYPI_TOP_COUNT, 15_000);
  assert.equal(selection.packages.length, PYPI_TOP_COUNT);
  assert.match(selection.sha256, /^[a-f0-9]{64}$/u);
  assert.equal(selection.packages[0]?.rank, 1);
  assert.match(selection.sourceUrl, /hugovk\/top-pypi-packages\/[a-f0-9]{40}\//u);
  assert.match(selection.sourceDate, /^\d{4}-\d{2}-\d{2}$/u);
});
