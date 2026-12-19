import assert from "node:assert/strict";
import { test } from "node:test";

import { check } from "../../src/index.js";
import { versContains } from "../../src/vers.js";
import { buildGaps } from "../../tools/coverage/gaps.js";
import { loadExpectedRuntimes } from "../../tools/coverage/runtimes.js";
import { registryRules } from "../../tools/rules/rule-cases.js";

test("the active vendor inventories report zero runtime-line gaps through the weekly gap builder", async () => {
  const target = new Set(["elixir", "erlang", "powershell", "scala"]);
  const runtimes = (await loadExpectedRuntimes("tools/coverage/expected")).filter(({ runtime }) => target.has(runtime));
  assert.deepEqual(
    runtimes.map(({ runtime }) => runtime),
    ["elixir", "erlang", "powershell", "scala"],
  );

  for (const runtime of runtimes) {
    for (const line of runtime.lines) {
      assert.ok(versContains(line.lineVers, line.sampleVersion), `${runtime.runtime}/${line.id}`);
      assert.ok(line.firstReleased, `${runtime.runtime}/${line.id} should name its first known release`);
      if (line.end !== undefined) assert.ok(line.firstReleased <= line.end.date);
    }
  }

  const result = buildGaps({
    asOf: "2026-12-06",
    rules: await registryRules(process.cwd()),
    runtimes,
    freshness: {},
    sources: new Map(),
  });
  const actual = result.entries.filter(({ kind }) => kind === "runtime-line").map(({ key }) => key);
  assert.deepEqual(actual, []);
});

test("established grouped and scheduled rules show the date for the selected release line", () => {
  for (const [component, version, date] of [
    ["pkg:generic/scala", "2.11.0", null],
    ["pkg:generic/scala", "3.0.0", "2021-10-18"],
    ["pkg:generic/scala", "3.1.0", "2022-09-01"],
    ["pkg:generic/scala", "3.2.0", "2023-05-30"],
    ["pkg:generic/scala", "3.3.0", "2027-09-30"],
    ["pkg:generic/xcode", "15.4.0", "2025-04-24"],
    ["pkg:generic/xcode", "16.4.0", "2026-04-28"],
    ["pkg:generic/powershell", "6.0.0", "2019-02-13"],
    ["pkg:generic/powershell", "6.1.0", "2019-09-28"],
    ["pkg:generic/powershell", "6.2.0", "2020-09-04"],
    ["pkg:generic/powershell", "7.6.0", "2028-11-14"],
  ] as const) {
    assert.deepEqual(
      check(component, version).matches.map((match) => match.date),
      [date],
      component + "@" + version,
    );
  }
});
