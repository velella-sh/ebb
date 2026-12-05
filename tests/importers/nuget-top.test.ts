import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { nugetSelection, parseNugetSelection, NUGET_TOP_PATH } from "../../tools/importers/selection/nuget-top.js";

test("ranks recorded NuGet search rows by downloads and keeps Microsoft packages", async () => {
  const pages = JSON.parse(await readFile("tests/importers/recordings/nuget-search.json", "utf8")) as {
    skip: number;
    data: { id: string; totalDownloads: number }[];
  }[];
  const result = await nugetSelection(
    {
      now: new Date("2026-12-05"),
      async fetchText(url) {
        const query = new URL(url).searchParams;
        assert.equal(query.get("q"), "");
        assert.equal(query.get("take"), "1000");
        assert.equal(query.get("prerelease"), "false");
        assert.equal(query.get("semVerLevel"), "2.0.0");
        return JSON.stringify(pages.find((page) => page.skip.toString() === query.get("skip")));
      },
    },
    1_000,
    2,
  );
  assert.deepEqual(
    result.packages.map(({ id }) => id),
    [
      "Newtonsoft.Json",
      "Microsoft.Extensions.DependencyInjection",
      ...[...pages[1]!.data].sort((a, b) => b.totalDownloads - a.totalDownloads).map(({ id }) => id),
    ],
  );
});

test("the committed search snapshot records its partial size and rejects case-insensitive duplicates", async () => {
  const selection = parseNugetSelection(JSON.parse(await readFile(NUGET_TOP_PATH, "utf8")));
  assert.equal(selection.requested, 5_000);
  assert.equal(selection.packages.length, 4_000);
  const first = selection.packages[0]!;
  assert.throws(
    () => parseNugetSelection({ ...selection, packages: [first, { ...first, id: first.id.toUpperCase() }] }),
    /duplicate/,
  );
});

test("coverage distinguishes verified range coverage, successor coverage, and an uninspected selection", async () => {
  const { nugetCoverage } = await import("../../tools/coverage/nuget-deprecated.js");
  const { nugetDeprecationImporterFor } = await import("../../tools/importers/dotnet-2.js");
  const { deprecatedRanges, nugetVersions } = await import("../../tools/importers/nuget-deprecation.js");
  const { readRecording, replayContext } = await import("../../tools/importers/recording.js");
  const { execute } = await import("../../tools/importers/run.js");
  const ids = ["NEST", "xunit", "Microsoft.IdentityModel.Clients.ActiveDirectory", "Microsoft.AspNetCore.Mvc"];
  const file = "tests/importers/recordings/nuget-deprecation.json";
  const context = replayContext(await readRecording(file));
  const observations = await Promise.all(
    ids.map(async (id) => ({
      id,
      ranges: deprecatedRanges(await nugetVersions(context, id)),
    })),
  );
  const selection = {
    date: "2026-12-05",
    requested: 5_000,
    packages: ids.map((id) => ({ id, totalDownloads: 100 })),
  };
  const draft = await execute(nugetDeprecationImporterFor(ids, [], []), { replay: file });
  const result = nugetCoverage(selection, observations, draft.rules);
  assert.equal(result.coveredInObservedRegistrations, 4);
  assert.equal(result.alternateSuccessorsInObservedRegistrations, 3);
  assert.deepEqual(result.reasonPackagesInObservedRegistrations, { CriticalBugs: 0, Legacy: 4, Other: 1 });
  assert.equal(result.coveragePercent, null);
  const withoutNest = nugetCoverage(
    selection,
    observations,
    draft.rules.filter((rule) => rule.purl !== "pkg:nuget/NEST"),
  );
  assert.equal(withoutNest.coveredInObservedRegistrations, 3);
  assert.equal(withoutNest.alternateSuccessorsInObservedRegistrations, 2);
});
