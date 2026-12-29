import assert from "node:assert/strict";
import test from "node:test";
import { addTree, ranking, scanRegistry } from "../../tools/chokepoints/rank.js";
import type { PackageRecord } from "../../tools/importers/registry-crawl.js";

const record = (name: string, version: string, date: string, requirements: Record<string, string> = {}) =>
  ({
    name,
    checked: "2026-12-26",
    versions: [[version, date]],
    lines: { [version.split(".")[0]!]: { version, dependencies: requirements } },
    resolution: { [version]: { requirements } },
  }) satisfies PackageRecord;

const records = [
  record("app", "1.0.0", "2026-12-01", { "cross-spawn": "^7" }),
  record("cli", "1.0.0", "2026-12-01", { "cross-spawn": "^7" }),
  record("cross-spawn", "7.0.0", "2026-12-01", { which: "^2" }),
  record("which", "2.0.0", "2020-01-01"),
];

async function scan(order: PackageRecord[]) {
  const introducers: Parameters<typeof addTree>[0] = new Map();
  const totals = await scanRegistry(
    async function* () {
      for (const entry of order) yield { registry: "npm" as const, record: entry };
    },
    "2026-12-26",
    introducers,
  );
  return { totals, items: ranking(introducers) };
}

test("the ranking counts trees per introducer and does not depend on the input order", async () => {
  const first = await scan(records);
  assert.deepEqual(first, await scan([...records].reverse()));
  assert.deepEqual(first.totals, {
    packages: 4,
    resolved: 4,
    treesWithIssues: 0,
    treesWithOldLines: 3,
    releases: 4,
    releasesWithoutRequirements: 0,
  });
  assert.deepEqual(first.items, [
    {
      purl: "pkg:npm/cross-spawn",
      line: "7",
      trees: 3,
      oldLineCount: 1,
      oldLines: [
        {
          purl: "pkg:npm/which",
          line: "2",
          state: "quiet",
          date: "2020-01-01",
          trees: 3,
          path: [
            { purl: "pkg:npm/cross-spawn", version: "7.0.0" },
            { purl: "pkg:npm/which", version: "2.0.0" },
          ],
        },
      ],
    },
  ]);
});
