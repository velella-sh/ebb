import assert from "node:assert/strict";
import { test } from "node:test";
import { route } from "../../tools/gap-discovery/route.js";
import { unmatchedTypes } from "../../tools/coverage/gaps.js";
import { downloadCounts } from "../../tools/gap-discovery/downloads.js";
const gap = (purl: string) => ({ purl, sources: { scan: 2 } });
test("manifest requires positive evidence for floors, including scoped npm", () => {
  for (const [purl, floor, id] of [
    ["pkg:npm/%40scope/widget", 100000, "npm-deprecated"],
    ["pkg:nuget/Widget", 10000, "dotnet-2"],
    ["pkg:composer/vendor/widget", 100000, "php-2"],
  ] as const) {
    const row = gap(purl);
    assert.deepEqual(route(row, floor - 1), { ...row, downloads: floor - 1, reason: "below-floor" });
    assert.deepEqual(route(row), { ...row, reason: "downloads-unavailable" });
    const routed = route(row, floor);
    assert.ok("importer" in routed && routed.importer === id);
  }
  const hex = gap("pkg:hex/ecto");
  assert.deepEqual(route(hex), { ...hex, reason: "no-importer" });
  assert.deepEqual(route(gap("pkg:npm/a/b"), 200000), { ...gap("pkg:npm/a/b"), reason: "out-of-scope" });
  assert.deepEqual(
    unmatchedTypes([
      { ...hex, reason: "no-importer" },
      { ...gap("pkg:gem/gem"), sources: { sample: 6 }, reason: "no-importer" },
      { ...gap("pkg:npm/a"), reason: "below-floor" },
    ]).map((row) => row.type),
    ["gem", "hex"],
  );
});
test("a failed registry query cannot qualify an unknown package", async () => {
  const counts = await downloadCounts([gap("pkg:npm/ebb-not-in-ranking")], {
    now: new Date(),
    fetchText: async () => "{}",
  });
  assert.equal(counts.size, 0);
});
