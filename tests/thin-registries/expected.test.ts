import assert from "node:assert/strict";
import { test } from "node:test";

import { check } from "../../src/index.js";
import { versContains } from "../../src/vers.js";
import { buildGaps } from "../../tools/coverage/gaps.js";
import { loadExpectedRuntimes } from "../../tools/coverage/runtimes.js";
import { registryRules } from "../../tools/rule-cases.js";

test("weekly gap builder finds no Scala or Elixir gaps in the staged vendor inventories", async () => {
  const runtimes = await loadExpectedRuntimes("tools/coverage/thin-registries");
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
    asOf: "2026-12-05",
    rules: await registryRules(process.cwd()),
    runtimes,
    freshness: {},
    sources: new Map(),
  });
  const actual = result.entries.filter(({ kind }) => kind === "runtime-line").map(({ key }) => key);
  assert.deepEqual(
    actual.filter((key) => /^(elixir|scala)\//.test(key)),
    [],
  );
  assert.deepEqual(actual, ["erlang/23/missing-rule", "erlang/24/missing-rule", "powershell/7.6/missing-rule"]);
});

test("established grouped rules show the date for the selected release line", () => {
  for (const [component, version, date] of [
    ["pkg:generic/scala", "2.11.0", null],
    ["pkg:generic/scala", "3.0.0", "2021-10-18"],
    ["pkg:generic/scala", "3.1.0", "2022-09-01"],
    ["pkg:generic/scala", "3.2.0", "2023-05-30"],
    ["pkg:generic/scala", "3.4.0", "2024-08-22"],
    ["pkg:generic/scala", "3.5.2", "2024-12-10"],
    ["pkg:generic/scala", "3.6.2", "2025-05-07"],
    ["pkg:generic/scala", "3.7.4", "2026-01-22"],
    ["pkg:generic/scala", "3.8.4", "2026-09-03"],
    ["pkg:generic/xcode", "15.4.0", "2025-04-24"],
    ["pkg:generic/xcode", "16.4.0", "2026-04-28"],
    ["pkg:generic/powershell", "6.0.0", "2019-02-13"],
    ["pkg:generic/powershell", "6.1.0", "2019-09-28"],
    ["pkg:generic/powershell", "6.2.0", "2020-09-04"],
  ] as const) {
    assert.deepEqual(
      check(component, version).matches.map((match) => match.date),
      [date],
      component + "@" + version,
    );
  }

  const scalaLts = check("pkg:generic/scala", "3.3.0").matches;
  assert.deepEqual(
    scalaLts.map(({ ruleId, date, datePrecision }) => ({ ruleId, date, datePrecision })),
    [{ ruleId: "scala.runtime.scheduled-eol-3.3", date: "2027-09-30", datePrecision: "month" }],
  );
  assert.deepEqual(check("pkg:generic/powershell", "7.6.0").matches, []);
});
