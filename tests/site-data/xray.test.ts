import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipSync } from "node:zlib";
import type { PackageRecord } from "../../tools/importers/registry-crawl.js";
import { pack, xrayData } from "../../tools/site-data/xray/build.js";
import type { XrayData } from "../../tools/site-data/xray/data.js";
import tool, { xray } from "../../tools/site-data/xray/tool.js";

const record = (name: string, version: string, published: string, dependencies: object): PackageRecord => ({
  name,
  checked: "2026-12-01T00:00:00Z",
  versions: [[version, published]],
  lines: { [version.split(".")[0]!]: { version, dependencies } },
});

async function* crawl() {
  for (const each of [
    record("app", "2.0.0", "2026-11-01", { "old-lib": "^1.0.0", "new-lib": "^3.0.0" }),
    record("old-lib", "1.0.0", "2020-01-01", { "new-lib": "^3.0.0" }),
    record("new-lib", "3.0.0", "2026-10-01", {}),
  ])
    yield { registry: "npm" as const, record: each };
}

test("a crawl becomes a tree that lists each release once and marks old lines", async () => {
  const result = xray("pkg:npm/App", await xrayData(crawl, "2026-12-01"));
  assert.equal(result.status, "ok");
  assert.match(
    result.message,
    /^app 2\.0\.0: 2 dependencies, 0% on old lines and 1 on quiet lines, in npm data of 2026-12-01\.$/u,
  );
  assert.ok("records" in result);
  const rows = result.records as unknown as {
    Package: string;
    Depth: number;
    State: string;
    tree: { children: number[] };
  }[];
  assert.deepEqual(
    rows.map((row) => [row.Package, row.Depth, row.tree.children]),
    [
      ["app", 0, [1, 2]],
      ["new-lib", 1, []],
      ["old-lib", 1, [1]],
    ],
  );
  assert.equal(rows[2]!.State, "Quiet line (not end of life)");
});

test("a name outside the data, an empty name and a build without data say so", async () => {
  const data = await xrayData(crawl, "2026-12-01");
  assert.equal(xray("left-pad", data).status, "no-data");
  assert.equal(xray("  ", data).status, "error");
  const empty = await tool.run({ kind: "paste", text: "app" }, { data: async () => new Uint8Array() });
  assert.equal(empty.status, "no-data");
  const packed = gzipSync(JSON.stringify(data));
  const read = await tool.run({ kind: "url", value: "app" }, { data: async () => packed });
  assert.equal(read.status, "ok");
});

test("earlier years give each release a state per year, with no later release deciding it", async () => {
  const data = await xrayData(crawl, "2026-12-01", 2);
  assert.deepEqual(
    data.past!.map((snapshot) => snapshot.asOf),
    ["2025-01-01", "2026-01-01"],
  );
  const result = xray("old-lib", data);
  assert.ok("records" in result);
  const rows = result.records as { Package: string; timeline: { from: string; label: string }[] }[];
  // new-lib 3.0.0 came out in October 2026, so old-lib had nothing to bring in before then.
  assert.deepEqual(
    rows.map((row) => [row.Package, row.timeline.map((state) => state.label)]),
    [
      ["old-lib", ["Quiet line (not end of life)", "Quiet line (not end of life)", "Quiet line (not end of life)"]],
      ["new-lib", ["Not in the tree", "Not in the tree", "Current line"]],
    ],
  );
  // Over the limit, the oldest year goes first.
  const newest = { ...data, past: data.past!.slice(1) };
  assert.deepEqual(pack(data, pack(newest).length), pack(newest));
  assert.throws(() => pack(data, 10), /over 10/u);
});

test("a tree of 1,200 releases is returned whole", () => {
  const releases = Array.from({ length: 1201 }, (_, i): XrayData["releases"][number] =>
    i ? [i, "1.0.0", 0, 0] : [0, "1.0.0", 0, 0, ...Array.from({ length: 1200 }, (_, child) => child + 1)],
  );
  const names = releases.map((_, i) => `p${i}`);
  const result = xray("p0", { schemaVersion: "ebb.xray.v1", asOf: "2026-12-01", names, releases, roots: [0] });
  assert.ok("records" in result);
  assert.equal(result.records.length, 1201);
});
