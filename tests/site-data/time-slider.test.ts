import assert from "node:assert/strict";
import { test } from "node:test";
import { STACKS } from "../../examples/stacks/stacks.js";
import type { ExplorerData } from "../../tools/site-data/explorer.js";
import { MAX_INPUT_BYTES, MAX_PACKAGES, parseInput } from "../../tools/site-data/time-slider/input.js";
import slider, { rowTimeline, timeSlider } from "../../tools/site-data/time-slider/tool.js";
import { notRecentSince, statusAt, timelineRows } from "../../tools/site-data/time-slider/model.js";

test("timeline input reads package lists and SBOMs, and counts what it skips", () => {
  assert.deepEqual(parseInput("# a\npkg:npm/request@2.88.2\npkg:npm/left-pad 1.3.0\nrequest\npkg:npm/a 1 2\n"), {
    packages: [
      { purl: "pkg:npm/request", version: "2.88.2" },
      { purl: "pkg:npm/left-pad", version: "1.3.0" },
    ],
    skipped: 2,
  });
  const sbom = {
    bomFormat: "CycloneDX",
    specVersion: "1.6",
    components: [{ name: "request", purl: "pkg:npm/request@2.88.2" }, { name: "local" }],
  };
  assert.deepEqual(parseInput(JSON.stringify(sbom)), {
    packages: [{ purl: "pkg:npm/request", version: "2.88.2" }],
    skipped: 1,
  });
});

test("timeline input rejects invalid and oversized input", () => {
  assert.throws(() => parseInput("  "), /Enter a package list/u);
  assert.throws(() => parseInput("{not json"), /SBOM|JSON/u);
  assert.throws(() => parseInput("request"), /No package URL/u);
  assert.throws(() => parseInput("x".repeat(MAX_INPUT_BYTES + 1)), /larger than/u);
  const many = Array.from({ length: MAX_PACKAGES + 1 }, (_, i) => `pkg:npm/a${i}`).join("\n");
  assert.throws(() => parseInput(many), /more than/u);
});

test("timeline keeps end of life apart from quiet", async () => {
  const data: ExplorerData = {
    dataVersion: "2026.12.19",
    rules: [
      {
        id: "npm.a.eol",
        slug: "npm-a-eol",
        purl: "pkg:npm/a",
        vers: "vers:npm/<2.0.0",
        event: "end-of-life",
        deadline: "2027-06-01",
        source: "https://example.com/",
        versionRule: true,
      },
    ],
  };
  const quiet = { line: "1", state: "quiet" as const, date: "2024-02-29", url: "", observed: "2026-12-27" };
  const index = { observed: {}, lookup: async (purl: string) => [{ ...quiet, purl }] };
  const [a, b, c] = await timelineRows(
    [{ purl: "pkg:npm/a", version: "1.0.0" }, { purl: "pkg:npm/b", version: "1.0.0" }, { purl: "pkg:npm/c" }],
    data,
    index,
  );
  const today = "2026-12-27";
  assert.equal(notRecentSince("2024-02-29"), "2025-03-01");
  assert.equal(statusAt(a!, "2025-01-01", today), "open");
  assert.equal(statusAt(a!, today, today), "quiet");
  assert.equal(statusAt(a!, "2027-06-01", today), "ended");
  assert.equal(statusAt(b!, "2099-01-01", today), "quiet");
  assert.equal(statusAt(c!, today, today), "unknown");
});

test("the slider states change on their dates and keep quiet apart from ended", () => {
  const row = {
    purl: "pkg:npm/a",
    version: "1.0.0",
    notices: [{ rule: "r", event: "end-of-life", date: "2027-06-01", source: "https://example.com/" }],
    line: {
      line: "1",
      state: "quiet" as const,
      date: "2026-03-01",
      url: "",
      observed: "2026-12-27",
      purl: "pkg:npm/a",
    },
  };
  assert.deepEqual(rowTimeline(row, "2026-12-27"), [
    { label: "No end reached", tone: "ok" },
    { from: "2027-03-01", label: "Quiet (not end of life)", tone: "warning" },
    { from: "2027-06-01", label: "Ended (published)", tone: "danger" },
  ]);
});

test("the slider tool reports bad input as an error, and says when release activity is missing", async () => {
  const data: ExplorerData = { dataVersion: "2026.12.19", rules: [] };
  assert.equal((await timeSlider("request", data, new Uint8Array(), "2026-12-27")).status, "error");
  const result = await timeSlider("pkg:npm/a@1.0.0", data, new Uint8Array(), "2026-12-27");
  assert.match(result.message, /no release activity/u);
  assert.deepEqual(result.records[0]?.timeline, [{ label: "No data" }]);
});

test("each example list parses whole, and an address opens it by name only", async () => {
  const data: ExplorerData = { dataVersion: "2026.12.19", rules: [] };
  const files: Record<string, Uint8Array> = {
    "_data/site-records/explorer.json": new TextEncoder().encode(JSON.stringify(data)),
    "_data/site-records/lines.idx": new Uint8Array(),
  };
  const context = { data: async (name: string) => files[name]! };
  for (const [name, list] of Object.entries(STACKS)) {
    const packages = list.split("\n").length;
    assert.equal(parseInput(list).skipped, 0, name);
    const result = await slider.run({ kind: "url", value: name }, context);
    assert.equal(result.records.length, packages, name);
  }
  for (const value of ["pkg:npm/request@2.88.2", "toString"])
    assert.equal((await slider.run({ kind: "url", value }, context)).status, "error", value);
});
