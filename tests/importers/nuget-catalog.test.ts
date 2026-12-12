import assert from "node:assert/strict";
import { test } from "node:test";
import { nugetDeprecationImporterFor } from "../../tools/importers/dotnet-2.js";
import { NUGET_CATALOG_URL, nugetCatalogImporter } from "../../tools/importers/nuget-catalog.js";
import type { NugetCatalogState } from "../../tools/importers/nuget-catalog.js";
import { registrationUrl } from "../../tools/importers/nuget-deprecation.js";

test("the NuGet catalog resumes through tied commits and drafts only confirmed packages above the floor", async () => {
  const cursor = "2026-12-08T00:00:00.0000001Z";
  const through = "2026-12-08T00:00:00.0000002Z";
  const later = "2026-12-08T00:00:00.0000003Z";
  const page = (num: number) => `https://api.nuget.org/v3/catalog0/page${num}.json`;
  const event = (id: string, commitTimeStamp = through) => ({ "nuget:id": id, commitTimeStamp });
  const calls: string[] = [];
  const context = {
    now: new Date("2026-12-09"),
    async fetchText(url: string) {
      calls.push(url);
      if (url === NUGET_CATALOG_URL) {
        return JSON.stringify({
          items: [cursor, through, through, later].map((commitTimeStamp, index) => ({
            "@id": page(index),
            commitTimeStamp,
          })),
        });
      }
      if (url === page(1))
        return JSON.stringify({ items: [event("Excluded", cursor), event("_Present"), event("_present")] });
      if (url === page(2)) return JSON.stringify({ items: [event("Below")] });
      const id = ["_present", "below"].find((name) => registrationUrl(name) === url);
      if (id)
        return JSON.stringify({
          items: [
            {
              items: ["1.0.0", "1.1.0", "2.0.0"].map((version) => ({
                catalogEntry: {
                  id,
                  version,
                  ...(version.startsWith("1") && { deprecation: { reasons: ["CriticalBugs"] } }),
                },
              })),
            },
          ],
        });
      if (url.includes("/query?")) {
        const name = new URL(url).searchParams.get("q")?.split(":")[1];
        return JSON.stringify({ data: [{ id: name, totalDownloads: name === "_present" ? 10_000 : 9_999 }] });
      }
      assert.fail(`Unexpected request: ${url}`);
    },
  };
  let saved: NugetCatalogState | undefined;
  const output = await nugetCatalogImporter(
    { cursor, packages: [] },
    (state) => {
      saved = state;
    },
    1,
  ).import(context);
  const direct = await nugetDeprecationImporterFor(["_present"], [], [], true).import(context);
  assert.deepEqual(output.rules, direct.rules);
  assert.deepEqual(saved, { cursor: through, packages: ["Below", "_present"] });
  assert.equal(output.rules.length, 1);
  assert.ok(calls.includes(page(2)));
  assert.ok(!calls.includes(page(0)) && !calls.includes(page(3)));

  let writes = 0;
  await assert.rejects(
    nugetCatalogImporter({ cursor, packages: [] }, () => writes++, 1).import({
      ...context,
      fetchText(url) {
        if (url === registrationUrl("_present")) throw new Error("Temporary registry failure");
        return context.fetchText(url);
      },
    }),
    /Temporary registry failure/,
  );
  assert.equal(writes, 0);
});
