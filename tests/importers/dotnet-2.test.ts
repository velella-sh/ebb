import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";

import { validateRegistryV2 } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { NUGET_LEGACY_CANDIDATES as NUGET_CANDIDATES } from "../../tools/importers/dotnet-candidates.js";
import { nugetDeprecationImporterFor, obsoleteDate, registrationUrl } from "../../tools/importers/dotnet-2.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const nugetDeprecationImporter = nugetDeprecationImporterFor([], [], NUGET_CANDIDATES);
const recording = resolve("tests/importers/recordings/dotnet-2.json");

function inline(packages: Record<string, unknown>, now = "2026-10-18"): ImporterContext {
  return {
    now: new Date(`${now}T12:00:00Z`),
    async fetchText(url) {
      const body = packages[url];
      if (body === undefined) throw new Error(`unexpected ${url}`);
      return JSON.stringify(body);
    },
  };
}

const leaf = (version: string, deprecation?: object, listed = true) => ({
  catalogEntry: { version, listed, ...(deprecation ? { deprecation } : {}) },
});
const registration = (...items: object[]) => ({ items: [{ items }] });
const legacy = {
  reasons: ["Legacy"],
  message: "Please note, this package is obsolete as of 3/31/2023.",
  alternatePackage: { id: "Azure.Storage.Common" },
};

test("dotnet-2 replays recorded publisher flags and keeps exact range endpoints, offline", async () => {
  const drafts = await execute(nugetDeprecationImporter, { replay: recording });
  assert.deepEqual(
    drafts.rules.map((rule) => rule.id),
    [
      "dotnet.package.microsoft-azure-documentdb.deprecated",
      "dotnet.package.microsoft-azure-servicebus.deprecated",
      "dotnet.package.microsoft-azure-storage-blob.deprecated",
      "dotnet.package.system-data-sqlclient.deprecated-4-6-0",
      "dotnet.package.windowsazure-storage.deprecated",
    ],
  );
  const storage = drafts.rules.find((rule) => rule.purl === "pkg:nuget/WindowsAzure.Storage")!;
  assert.ok(versContains(storage.vers, "9.3.3"));
  assert.ok(!versContains(storage.vers, "9.4.0"));
  assert.equal(storage.event, "deprecated");
  assert.equal(storage.deadline, "2023-03-31");
  assert.equal(storage.replacement, "Azure.Storage.Common");
  assert.equal(storage.provenance.importer, "dotnet-2");
  assert.equal(storage.provenance.reviewer, "ebb-importer");
  assert.equal(
    drafts.rules.find((rule) => rule.purl === "pkg:nuget/Microsoft.Azure.ServiceBus")!.deadline,
    "2026-09-30",
  );
  assert.equal(
    drafts.rules.find((rule) => rule.purl === "pkg:nuget/System.Data.SqlClient")!.vers,
    "vers:nuget/>=4.6.0|<=4.6.1",
  );
});

test("the legacy NuGet rules retain their IDs and dates in the more specific drafts", async () => {
  const drafts = (await execute(nugetDeprecationImporter, { replay: recording })).rules;
  const registry = validateRegistryV2(JSON.parse(await readFile("registry/dotnet.json", "utf8")));
  const committed = registry.rules.filter(
    (rule) =>
      rule.event === "deprecated" &&
      rule.vers === "vers:nuget/*" &&
      NUGET_CANDIDATES.some((id) => rule.purl === `pkg:nuget/${id}`),
  );
  assert.ok(committed.length >= 1);
  for (const rule of committed) {
    const draft = drafts.find((candidate) => candidate.id === rule.id);
    assert.ok(draft, `${rule.id} is drafted by the importer`);
    for (const field of ["purl", "event", "deadline"] as const)
      assert.deepEqual(rule[field], draft[field], `${rule.id} ${field}`);
  }
});

test("dotnet-2 drafts only the flagged range and skips a single broken, unlisted, or unflagged release", async () => {
  const id = (name: string) => registrationUrl(name);
  const candidates = NUGET_CANDIDATES.slice(0, 4);
  const responses: Record<string, unknown> = {
    [id(candidates[0]!)]: registration(leaf("1.0.0", legacy), leaf("2.0.0")),
    [id(candidates[1]!)]: registration(leaf("1.0.0", { reasons: ["CriticalBugs"], message: "bug" })),
    [id(candidates[2]!)]: registration(leaf("1.0.0", legacy, false)),
    [id(candidates[3]!)]: registration(leaf("1.0.0")),
    [id(NUGET_CANDIDATES[4]!)]: registration(leaf("1.0.0", legacy)),
  };
  const out = await nugetDeprecationImporter.import(inline(responses));
  assert.deepEqual(
    out.rules.map((rule) => rule.purl),
    [`pkg:nuget/${NUGET_CANDIDATES[0]}`, `pkg:nuget/${NUGET_CANDIDATES[4]}`],
  );
  const notes = out.notes.join("\n");
  assert.equal(out.rules[0]!.vers, "vers:nuget/1.0.0");
  assert.equal(notes.split("\n").length, 3);
});

test("dotnet-2 follows linked pages and stops the run on a failed request", async () => {
  const linked = (name: string) => ({
    items: [{ "@id": registrationUrl(name).replace("index.json", "page/1.0.0/1.0.0.json") }],
  });
  const responses: Record<string, unknown> = {};
  for (const name of NUGET_CANDIDATES) {
    responses[registrationUrl(name)] = linked(name);
    responses[registrationUrl(name).replace("index.json", "page/1.0.0/1.0.0.json")] = {
      items: [leaf("1.0.0", legacy)],
    };
  }
  assert.equal((await nugetDeprecationImporter.import(inline(responses))).rules.length, NUGET_CANDIDATES.length);
  await assert.rejects(
    nugetDeprecationImporter.import({
      now: new Date(),
      async fetchText() {
        throw new Error("HTTP 503");
      },
    }),
    /HTTP 503/,
  );
});

test("recorded NEST, xunit, ADAL and the MVC old range produce reviewable drafts with valid sources", async () => {
  const ids = ["NEST", "xunit", "Microsoft.IdentityModel.Clients.ActiveDirectory", "Microsoft.AspNetCore.Mvc"];
  const context = replayContext(await readRecording("tests/importers/recordings/nuget-deprecation.json"));
  const drafts = await runImporter(nugetDeprecationImporterFor(ids, [], []), context);
  const nest = drafts.rules.find((rule) => rule.purl === "pkg:nuget/NEST")!;
  assert.equal(nest.vers, "vers:nuget/7.17.5");
  assert.equal(nest.replacements?.[0]?.purl, "pkg:nuget/Elastic.Clients.Elasticsearch");
  assert.equal(nest.replacements?.[0]?.vers, "vers:nuget/*");
  assert.match(nest.summary, /Legacy/);
  assert.equal(nest.provenance.reviewer, "ebb-importer");
  assert.equal(nest.confidence, "likely");
  assert.deepEqual(
    nest.sources.map(({ url }) => url),
    [
      "https://www.nuget.org/packages/NEST",
      registrationUrl("NEST"),
      "https://api.nuget.org/v3/registration5-gz-semver2/nest/page/7.17.0/7.17.5.json",
    ],
  );
  assert.ok(
    drafts.rules
      .find((rule) => rule.purl === "pkg:nuget/xunit")
      ?.replacements?.some((entry) => entry.name === "xunit.v3"),
  );
  assert.ok(drafts.rules.some((rule) => rule.purl === "pkg:nuget/Microsoft.IdentityModel.Clients.ActiveDirectory"));
  assert.ok(
    drafts.rules.some((rule) => rule.purl === "pkg:nuget/Microsoft.AspNetCore.Mvc" && versContains(rule.vers, "2.0.4")),
  );
});

test("dotnet-2 leaves a malformed publisher successor interval for review", async () => {
  const name = "Example";
  const issue = { reasons: ["Legacy"], alternatePackage: { id: "Supported", range: 42 } };
  const draft = await nugetDeprecationImporterFor([name], [], []).import(
    inline({
      [registrationUrl(name)]: registration(leaf("1.0", issue)),
    }),
  );
  assert.equal(draft.rules[0]?.replacements, undefined);
  assert.match(draft.notes[0]!, /alternate package or version range requires review/);
});

test("obsoleteDate reads the Azure SDK wording and nothing else", () => {
  assert.equal(obsoleteDate("this package is obsolete as of 3/31/2023 and"), "2023-03-31");
  assert.equal(obsoleteDate("Obsolete as of 9/30/2026."), "2026-09-30");
  assert.equal(obsoleteDate("obsolete as of 13/45/2023"), undefined);
  assert.equal(obsoleteDate("use something else"), undefined);
});

test("dotnet-2 retains a publisher's same-package upgrade range", async () => {
  const url = registrationUrl("Example");
  const ctx = inline({
    [url]: registration(
      leaf("1.0.0", { reasons: ["Legacy"], alternatePackage: { id: "example", range: "[2.0.0, )" } }),
      leaf("2.0.0"),
    ),
  });
  const { rules } = await runImporter(nugetDeprecationImporterFor(["Example"], [], []), ctx);
  assert.deepEqual(rules[0]?.replacements, [
    { purl: "pkg:nuget/example", kind: "upgrade", name: "example", vers: "vers:nuget/>=2.0.0" },
  ]);
});

test("NuGet keeps publisher text verbatim and marks only verified absences", async () => {
  const source = registrationUrl("Sample");
  const message = 'Keep "version(s)" and spacing  unchanged.';
  const ctx = inline({ [source]: registration(leaf("1.0.0", { reasons: ["Legacy"], message })) });
  const {
    rules: [rule],
  } = await nugetDeprecationImporterFor(["Sample"], [], [], true).import(ctx);
  assert.equal(
    rule?.summary,
    `NuGet marks 1 listed stable version of Sample as deprecated (reason: Legacy). The publisher's message: "${message}"`,
  );
  assert.deepEqual(rule?.noDeadline, { reason: "vendor-gives-no-date", source, checkedAt: "2026-10-18" });
  assert.deepEqual(rule?.noSuccessor, { reason: "vendor-names-none", source });
  assert.equal(rule?.singleSource?.reason, "sole-publisher");
});
