import { readFileSync } from "node:fs";
import type { RegistryV2 } from "../../src/registry.js";
import { latestRuntimeSupport } from "../../tools/importers/latest-runtime.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { versContains } from "../../src/vers.js";
import { nodeEnginesVers, requiresPythonVers } from "../../tools/importers/compat-ranges.js";
import { measureFreshness } from "../../tools/importers/freshness.js";
import { execute } from "../../tools/importers/run.js";
import { runtimeSupportImporter } from "../../tools/importers/runtime-support.js";

test("recorded registry metadata groups releases while retaining gaps", async () => {
  const { table, notes } = await execute(runtimeSupportImporter(["pkg:npm/%40npmcli/move-file", "pkg:pypi/goobook"]), {
    replay: "tests/fixtures/compat/registry-recording.json",
  });
  const [npm, unions, , pypi, shared] = table.rows;
  assert.equal(table.rows.length, 5);
  assert.equal(npm?.subjectVers, "vers:npm/1.0.1|1.1.0|1.1.1|1.1.2");
  assert.equal(npm?.requires[0]?.vers, "vers:semver/>=10.0.0");
  assert.equal(unions?.requires[0]?.vers, "vers:semver/>=12.13.0|<13.0.0|>=14.15.0|<15.0.0|>=16.0.0");
  assert.equal(pypi?.subjectVers, "vers:pypi/3.5.2");
  assert.equal(pypi?.requires[0]?.vers, "vers:pypi/>=3.7|<4.0");
  assert.equal(shared?.subjectVers, "vers:pypi/3.5.3|3.5.4");
  assert.equal(shared?.requires[0]?.vers, "vers:pypi/>=3.9|<4.0");
  assert.ok(table.rows.every(({ kind, source }) => kind === "declared" && source.accessedAt === "2026-11-28"));
  assert.ok(notes.every((note) => note.includes("no runtime range was declared")));
  const freshness = measureFreshness([], { maxAgeDays: { "runtime-support": 30 } }, "2026-12-29", table.rows);
  assert.equal(freshness.sources[0]?.status, "missed");
  assert.equal(freshness.sources[0]?.lastReviewedAt, "2026-11-28");
});

test("native range normalization preserves disjoint arms, wildcard exclusions and compatible releases", () => {
  assert.equal(nodeEnginesVers("^20.19.0 || >=22.12.0 || >=24.0.0"), "vers:semver/>=20.19.0|<21.0.0|>=22.12.0");
  const python = requiresPythonVers("~=3.10,!=3.11.*,!=3.12.2");
  for (const version of ["3.10", "3.12.1", "3.13"]) assert.equal(versContains(python, version), true, version);
  for (const version of ["3.9", "3.11.8", "3.12.2", "4.0"]) assert.equal(versContains(python, version), false, version);
  assert.throws(() => requiresPythonVers("===any"));
  assert.throws(() => nodeEnginesVers("not a range"));
});

test("the configured runtime-support inventory reports missing and conflicting registry metadata", async () => {
  const { table, notes } = await runtimeSupportImporter().import({
    now: new Date("2026-12-08T12:00:00Z"),
    async fetchText(url) {
      if (url === "https://registry.npmjs.org/request") {
        return JSON.stringify({
          versions: { invalid: { engines: { node: ">=18" } }, "2.88.2": { engines: { node: "unknown" } } },
        });
      }
      if (url === "https://pypi.org/pypi/django/json") {
        return JSON.stringify({
          releases: {
            "4.0": [{ requires_python: ">=3.8" }],
            "4.0.0": [{ requires_python: ">=3.9" }],
            "4.1": [{ requires_python: ">=3.8" }, { requires_python: ">=3.9" }],
            "4.2": [{ requires_python: ">=3.8" }],
          },
        });
      }
      throw new Error("HTTP 404");
    },
  });
  assert.deepEqual(
    table.rows.map(({ subject, subjectVers }) => [subject, subjectVers]),
    [["pkg:pypi/django", "vers:pypi/4.2"]],
  );
  assert.ok(notes.some((note) => note.includes("release version could not be ordered")));
  assert.ok(notes.some((note) => note.includes('could not normalize "unknown"')));
  assert.ok(notes.some((note) => note.includes("distributions disagreed on Requires-Python")));
  assert.ok(notes.some((note) => note.includes("equivalent release versions declared different ranges")));
  assert.ok(notes.some((note) => note.includes("registry returned 404")));
});

test("Node engine bounds distinguish partial versions from exact releases", () => {
  for (const [range, expected] of [
    ["18 - 20", ">=18.0.0|<21.0.0"],
    ["<18", "<18.0.0"],
    ["<=18", "<19.0.0"],
    ["18.x", ">=18.0.0|<19.0.0"],
    [">18.1.0", ">18.1.0"],
    ["<=18.0.0", "<=18.0.0"],
    ["18.0.0", "18.0.0"],
  ] as const)
    assert.equal(nodeEnginesVers(range), "vers:semver/" + expected, range);
});

test("latest release observations require complete, reviewed lifecycle coverage", async () => {
  const php: RegistryV2 = JSON.parse(readFileSync("registry/php.json", "utf8"));
  const now = new Date("2026-12-20");
  const read = (raw: string, rules = php.rules) =>
    latestRuntimeSupport(
      {
        now,
        fetchText: async () =>
          JSON.stringify({
            package: {
              versions: {
                prior: { version: "1.3.0", require: { php: "^8.2" } },
                dev: { version: "2.0.0-beta" },
                current: { version: "1.4.0", require: { php: raw } },
              },
            },
          }),
      },
      "pkg:composer/doctrine/doctrine-cache-bundle",
      rules,
    );
  assert.deepEqual(await read("^7.1"), php.runtimeSupport?.[0]);
  assert.equal(
    (
      await read(
        "^7.1",
        php.rules.filter((r) => r.id !== "php.runtime.eol-7.3"),
      )
    ).lines,
    undefined,
  );
  assert.equal((await read("^7.1 || ^8.2")).lines?.[0]?.version, "8.2.37");
  assert.equal((await read("unsupported")).lines, undefined);
  const pypi = await latestRuntimeSupport(
    {
      now,
      fetchText: async () =>
        JSON.stringify({
          info: { version: "1.0", requires_python: "<3.10" },
          urls: [{ requires_python: "<3.10" }, {}],
        }),
    },
    "pkg:pypi/example",
    [],
  );
  assert.equal(pypi.constraint, undefined);
  const node: RegistryV2 = JSON.parse(readFileSync("registry/nodejs.json", "utf8"));
  const npm = await latestRuntimeSupport(
    { now, fetchText: async () => JSON.stringify({ version: "1.0.0", engines: { node: "^20" } }) },
    "pkg:npm/example",
    node.rules,
  );
  assert.equal(npm.lines?.[0]?.ruleId, "nodejs.runtime.eol-20");
});
