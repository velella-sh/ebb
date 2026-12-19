import { metric } from "../../tools/metrics/header.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { validateRegistryV2 } from "../../src/registry.js";
import { nugetCoverage } from "../../tools/coverage/nuget-deprecated.js";

import { readRecording, replayContext } from "../../tools/importers/recording.js";

import { nugetSelection, parseNugetSelection, NUGET_TOP_PATH } from "../../tools/importers/selection/nuget-top.js";

test("ranks recorded NuGet search rows by downloads and keeps Microsoft packages", async () => {
  const context = replayContext(await readRecording("tests/importers/recordings/nuget-search.json"));
  const result = await nugetSelection(context, 1_000, 2);
  assert.deepEqual(
    result.packages.map(({ id }) => id),
    [
      "Newtonsoft.Json",
      "Microsoft.Extensions.DependencyInjection",
      "SQLitePCLRaw.lib.e_sqlite3.osx",
      "ServiceStack.Interfaces",
    ],
  );
  assert.deepEqual(context.unused(), []);
});

test("the committed search snapshot records its selected size and rejects case-insensitive duplicates", async () => {
  const selection = parseNugetSelection(JSON.parse(await readFile(NUGET_TOP_PATH, "utf8")));
  assert.equal(selection.requested, 4_000);
  assert.equal(selection.packages.length, 4_000);
  assert.equal(parseNugetSelection({ ...selection, requested: 5_000 }).requested, 4_000);
  const first = selection.packages[0]!;
  assert.throws(
    () => parseNugetSelection({ ...selection, packages: [first, { ...first, id: first.id.toUpperCase() }] }),
    /duplicate/,
  );
});

test("coverage distinguishes verified range coverage, successor coverage, and an uninspected selection", async () => {
  const { nugetDeprecationImporterFor } = await import("../../tools/importers/dotnet-2.js");
  const { deprecatedRanges, nugetVersions } = await import("../../tools/importers/nuget-deprecation.js");
  const { runImporter } = await import("../../tools/importers/run.js");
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
    requested: 4_000,
    packages: ids.map((id) => ({ id, totalDownloads: 100 })),
  };
  const draft = await runImporter(nugetDeprecationImporterFor(ids, [], []), context);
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

test("the committed NuGet report accounts for every selected registration and meets the coverage target", async () => {
  const selection = parseNugetSelection(JSON.parse(await readFile(NUGET_TOP_PATH, "utf8")));
  const { selectionDate, observations } = JSON.parse(
    await readFile("metrics/coverage/nuget-deprecated-observations.json", "utf8"),
  );
  assert.equal(selectionDate, selection.date);
  assert.deepEqual(
    observations.map(({ id }: { id: string }) => id),
    selection.packages.map(({ id }) => id),
  );
  const { rules } = validateRegistryV2(await readFile("registry/dotnet.json", "utf8"));
  const report = nugetCoverage(selection, observations, rules);
  assert.equal(report.complete, true);
  assert.ok((report.coveragePercent ?? 0) >= 90, `Coverage is ${report.coveragePercent}%`);
  assert.deepEqual(metric(report), JSON.parse(await readFile("metrics/coverage/nuget-deprecated.json", "utf8")));
});

test("coverage accepts an exact upgrade inside a publisher range that also contains the affected version", async () => {
  const { rules } = validateRegistryV2(await readFile("registry/dotnet.json", "utf8"));
  const selection = { date: "2026-12-05", requested: 1, packages: [{ id: "Example", totalDownloads: 100 }] };
  const observations = [
    {
      id: "Example",
      ranges: [
        { versions: ["1.0.0"], reasons: ["Legacy" as const], alternatePackage: { id: "Example", range: "[1.0.0, )" } },
      ],
    },
  ];
  const rule = {
    ...rules[0]!,
    purl: "pkg:nuget/Example",
    event: "deprecated" as const,
    vers: "vers:nuget/1.0.0",
    replacements: [{ kind: "upgrade" as const, name: "Example", purl: "pkg:nuget/Example", vers: "vers:nuget/2.0.0" }],
  };
  assert.equal(nugetCoverage(selection, observations, [rule]).alternateTargetsInObservedRegistrations, 1);
  rule.replacements[0]!.vers = "vers:nuget/>=1.0.0";
  assert.equal(nugetCoverage(selection, observations, [rule]).alternateTargetsInObservedRegistrations, 0);
});
