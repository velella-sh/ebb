import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { versContains } from "../../src/vers.js";
import {
  alternateVers,
  deprecatedRanges,
  nugetVersions,
  registrationUrl,
} from "../../tools/importers/nuget-deprecation.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { scanCheckpoint } from "../../tools/importers/scan-checkpoint.js";
import { ImporterError } from "../../tools/importers/types.js";

const path = "tests/importers/recordings/nuget-deprecation.json";

test("the coverage CLI measures the recorded subset against the full NuGet selection", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-nuget-coverage-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const output = join(dir, "coverage.json");
  execFileSync(process.execPath, ["dist/tools/coverage/nuget-deprecated.js", path, output]);
  const report = JSON.parse(await readFile(output, "utf8"));
  assert.ok(report.deprecatedInObservedRegistrations > 0);
  assert.ok(report.observedRegistrations < report.requested);
  assert.equal(report.complete, false);
  assert.equal(report.coveragePercent, null);
});

test("replays official NuGet linked pages, whole-package and old-major flags", async () => {
  const context = replayContext(await readRecording(path));
  const nest = deprecatedRanges(await nugetVersions(context, "NEST"));
  assert.deepEqual(
    nest.map(({ vers, reasons, alternatePackage }) => ({ vers, reasons, alternatePackage })),
    [
      {
        vers: "vers:nuget/7.17.5",
        reasons: ["Legacy"],
        alternatePackage: { id: "Elastic.Clients.Elasticsearch", range: "*" },
      },
    ],
  );
  const xunit = deprecatedRanges(await nugetVersions(context, "xunit"));
  assert.equal(xunit.length, 1);
  assert.equal(xunit[0]!.versions.length, 33);
  assert.equal(xunit[0]!.alternatePackage?.id, "xunit.v3");
  assert.ok(versContains(xunit[0]!.vers, "2.9.3"));
  assert.ok(!versContains(xunit[0]!.vers, "3.0.0"));
  const mvc = deprecatedRanges(await nugetVersions(context, "Microsoft.AspNetCore.Mvc"));
  assert.deepEqual([...new Set(mvc.flatMap((range) => range.reasons))].sort(), ["Legacy", "Other"]);
  assert.ok(mvc.some((range) => versContains(range.vers, "2.0.4")));
  assert.ok(mvc.every((range) => !versContains(range.vers, "2.1.0")));
});

test("a CriticalBugs notice needs more than one release and the whole listed major", async () => {
  const entry = (version: string, deprecation?: object, listed = true) => ({
    catalogEntry: { version, listed, ...(deprecation ? { deprecation } : {}) },
  });
  const bugs = {
    reasons: ["criticalbugs"],
    message: "Broken major",
    alternatePackage: { id: "Safe", range: "[3.1,4.0)" },
  };
  const versions = await nugetVersions(
    {
      now: new Date("2026-12-05"),
      async fetchText() {
        return JSON.stringify({
          items: [
            {
              items: [
                entry("3.0.0", bugs),
                entry("1.0.0", bugs),
                entry("2.0.0", bugs),
                entry("2.0.1"),
                entry("3.0.1", bugs),
                entry("3.0.2", undefined, false),
                entry("3.1.0-preview", bugs),
              ],
            },
          ],
        });
      },
    },
    "Example",
  );
  assert.deepEqual(
    deprecatedRanges(versions).map(({ vers, reasons }) => ({ vers, reasons })),
    [{ vers: "vers:nuget/>=3.0.0|<=3.0.1", reasons: ["CriticalBugs"] }],
  );
});

test("known clean releases split affected runs and unknown reasons follow NuGet's Other policy", async () => {
  const legacy = { reasons: ["LEgacy", "not-a-reason"] };
  const versions = await nugetVersions(
    {
      now: new Date("2026-12-05"),
      async fetchText() {
        const row = (version: string, deprecation?: object) => ({
          catalogEntry: { version, listed: true, deprecation },
        });
        return JSON.stringify({
          items: [
            { items: [row("1.0", legacy), row("1.1"), row("1.2", legacy), row("1.3", { reasons: ["not-a-reason"] })] },
          ],
        });
      },
    },
    "Example",
  );
  assert.deepEqual(
    deprecatedRanges(versions).map(({ vers, reasons }) => ({ vers, reasons })),
    [
      { vers: "vers:nuget/1.0", reasons: ["Legacy"] },
      { vers: "vers:nuget/1.2", reasons: ["Legacy"] },
      { vers: "vers:nuget/1.3", reasons: ["Other"] },
    ],
  );
});

test("rejects links outside a package's NuGet registration", async () => {
  const url = registrationUrl("Example");
  await assert.rejects(
    nugetVersions(
      {
        now: new Date("2026-12-05"),
        async fetchText(request) {
          assert.equal(request, url);
          return JSON.stringify({ items: [{ "@id": "https://example.com/nuget" }] });
        },
      },
      "Example",
    ),
    /Unexpected NuGet registration page/,
  );
});

test("resuming a NuGet scan refreshes a registration index that points to a removed page", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-nuget-registration-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = registrationUrl("Example");
  const oldPage = new URL("page/1.0.0/1.0.1.json", root).href;
  const newPage = new URL("page/1.0.0/1.0.2.json", root).href;
  const now = new Date("2026-12-05");
  const start = await scanCheckpoint(
    {
      now,
      async fetchText(url) {
        assert.equal(url, root);
        return JSON.stringify({ items: [{ "@id": oldPage }] });
      },
    },
    directory,
    "example",
    1,
  );
  await assert.rejects(nugetVersions(start, "Example"), /request cap/);
  const resumed = await scanCheckpoint(
    {
      now,
      async fetchText(url, options) {
        if (url === oldPage) throw new ImporterError(`GET ${oldPage} failed: HTTP 404`);
        assert.equal(options?.refresh, true);
        if (url === root) return JSON.stringify({ items: [{ "@id": newPage }] });
        assert.equal(url, newPage);
        return JSON.stringify({ items: [{ catalogEntry: { version: "1.0.2" } }] });
      },
    },
    directory,
    "example",
    3,
  );
  const expected = [{ version: "1.0.2", stable: true, source: newPage }];
  assert.deepEqual(await nugetVersions(resumed, "Example"), expected);
  assert.deepEqual(await nugetVersions(resumed, "Example"), expected);
});

test("converts alternate intervals without widening malformed or inverted ranges", () => {
  assert.equal(alternateVers("*"), "vers:nuget/*");
  assert.equal(alternateVers("[1.0]"), "vers:nuget/1.0");
  assert.equal(alternateVers("1.0"), "vers:nuget/>=1.0");
  assert.equal(alternateVers("[1.0,2.0)"), "vers:nuget/>=1.0|<2.0");
  assert.equal(alternateVers("(,2.0]"), "vers:nuget/<=2.0");
  assert.equal(alternateVers("[2.0,1.0]"), undefined);
  assert.equal(alternateVers("1.*"), undefined);
});
