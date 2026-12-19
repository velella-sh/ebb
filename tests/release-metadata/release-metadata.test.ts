import { toolWorkspace } from "../tool-workspace.js";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";

import { daysBetween, releaseMetadata } from "../../src/release-metadata.js";
import { importReleaseMetadata } from "../../tools/importers/release-metadata.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const json = async (path: string): Promise<Record<string, any>> => JSON.parse(await readFile(path, "utf8"));
const vectors = (await json("tests/release-metadata/vectors.json")) as {
  cases: {
    purl: string;
    version: string;
    asOf: string;
    expected: null | { releasedAt: string; ageDays: number | null; usage: boolean };
  }[];
};

test("conformance vectors cover dated, undated and unknown releases", () => {
  for (const { purl, version, asOf, expected } of vectors.cases) {
    const actual = releaseMetadata(purl, version, { asOf });
    if (!expected) {
      assert.deepEqual(actual, { status: "unknown" }, `${purl}@${version}`);
      continue;
    }
    assert.equal(actual.status, "known");
    if (actual.status !== "known") continue;
    assert.deepEqual(
      [actual.releasedAt, actual.ageDays, actual.usage !== undefined],
      [expected.releasedAt, expected.ageDays, expected.usage],
    );
  }
  assert.throws(() => releaseMetadata("pkg:npm/left-pad", "1.3.0", { asOf: "2026-02-30" }), TypeError);
  assert.equal(daysBetween("2024-02-28", "2024-03-01"), 2);
});

test("the shipped table validates, is sorted, and attributes every number to a source and day", async () => {
  const table: { rows: { purl: string; usage?: { period: { start: string; end: string } } }[] } = (await json(
    "registry/tables/release-metadata.json",
  )) as never;
  const validate = new Ajv2020({ allErrors: true, strict: true }).compile(
    await json("schemas/release-metadata.v1.schema.json"),
  );
  assert.ok(validate(table), JSON.stringify(validate.errors));
  const purls = table.rows.map((row: { purl: string }) => row.purl);
  assert.deepEqual(
    purls,
    [...purls].sort((a, b) => a.localeCompare(b)),
  );
  for (const row of table.rows) {
    if (row.purl.startsWith("pkg:pypi/")) assert.equal(row.usage, undefined, "PyPI publishes no download numbers");
    if (row.usage) assert.ok(row.usage.period.start <= row.usage.period.end);
  }
  assert.ok(Buffer.byteLength(JSON.stringify(table)) < 262_144);
});

test("older records without usage stay valid", async () => {
  const validate = new Ajv2020({ strict: true }).compile(await json("schemas/release-metadata.v1.schema.json"));
  const minimal = {
    schemaVersion: "ebb.release-metadata.v1",
    rows: [
      {
        purl: "pkg:npm/x",
        source: { url: "https://registry.npmjs.org/x", accessedAt: "2026-12-13" },
        releases: [{ version: "1.0.0", releasedAt: "2020-01-01" }],
      },
    ],
  };
  assert.ok(validate(minimal));
});

const npmPackument = {
  versions: { "1.0.0": {}, "1.1.0": {}, "2.0.0": {}, "0.0.1": {} },
  time: {
    "1.0.0": "2020-01-02T23:59:59.000Z",
    "1.1.0": "2020-06-01T00:00:00.000Z",
    "2.0.0": "not a date",
    created: "2020-01-02T00:00:00.000Z",
  },
};
const pypiJson = {
  releases: {
    "1.0": [
      { upload_time_iso_8601: "2019-05-02T10:00:00.000000Z" },
      { upload_time_iso_8601: "2019-05-01T09:00:00.000000Z" },
    ],
    "1.1": [],
    "2.0": [{ upload_time_iso_8601: "2021-01-01T00:00:00.000000Z" }],
  },
};

function context(downloads?: unknown): ImporterContext & { requested: string[] } {
  const requested: string[] = [];
  return {
    now: new Date("2026-12-13T08:00:00Z"),
    requested,
    async fetchText(url) {
      requested.push(url);
      if (url === "https://registry.npmjs.org/pkg") return JSON.stringify(npmPackument);
      if (url === "https://registry.npmjs.org/@scope%2fpkg") return JSON.stringify(npmPackument);
      if (url === "https://pypi.org/pypi/my-proj/json") return JSON.stringify(pypiJson);
      if (url.startsWith("https://api.npmjs.org/downloads/") && downloads) return JSON.stringify(downloads);
      throw new Error(`unexpected ${url}`);
    },
  };
}

test("importer records dates only where the registry gives them, and omits missing usage", async () => {
  const downloads = { downloads: 1234, start: "2026-12-06", end: "2026-12-12", package: "pkg" };
  const first = await importReleaseMetadata(context(downloads), ["pypi:My_Proj", "npm:pkg"]);
  const second = await importReleaseMetadata(context(downloads), ["npm:pkg", "pypi:My_Proj"]);
  assert.deepEqual(first, second, "reruns over the same responses reproduce the same table");
  const [npm, pypi] = first.rows;
  assert.equal(npm?.purl, "pkg:npm/pkg");
  assert.deepEqual(npm?.releases, [
    { version: "1.1.0", releasedAt: "2020-06-01" },
    { version: "1.0.0", releasedAt: "2020-01-02" },
  ]);
  assert.deepEqual(npm?.usage, {
    metric: "downloads",
    scope: "package",
    value: 1234,
    period: { start: "2026-12-06", end: "2026-12-12" },
    observedAt: "2026-12-13",
    source: { url: "https://api.npmjs.org/downloads/point/last-week/pkg", accessedAt: "2026-12-13" },
  });
  assert.equal(pypi?.purl, "pkg:pypi/my-proj");
  assert.deepEqual(pypi?.releases, [
    { version: "2.0", releasedAt: "2021-01-01" },
    { version: "1.0", releasedAt: "2019-05-01" },
  ]);
  assert.equal(pypi?.usage, undefined);
  const noUsage = await importReleaseMetadata(context(), ["npm:pkg"]);
  assert.equal(noUsage.rows[0]?.usage, undefined);
  const limited = await importReleaseMetadata(context(downloads), ["npm:pkg"], 1);
  assert.deepEqual(limited.rows[0]?.releases, [{ version: "1.1.0", releasedAt: "2020-06-01" }]);
  await assert.rejects(importReleaseMetadata(context(), ["gem:x"]), /Unsupported/);
});

test("npm download URLs preserve the scope marker and encode the slash", async () => {
  const ctx = context();
  await importReleaseMetadata(ctx, ["npm:@scope/pkg"]);
  assert.ok(ctx.requested.includes("https://api.npmjs.org/downloads/point/last-week/@scope%2Fpkg"));
  await assert.rejects(importReleaseMetadata(ctx, ["npm:@scope/@pkg"]), /Not an npm package name/);
});

test("release metadata CLI respects the observation date and version limit", (t) => {
  const { write, read, run } = toolWorkspace(t);
  write(
    "offline.mjs",
    `globalThis.fetch=async url=>Response.json(String(url).includes("/downloads/")?{downloads:10,start:"2026-12-06",end:"2026-12-12"}:${JSON.stringify(npmPackument)});`,
  );
  const result = run(
    "importers/release-metadata",
    "npm:pkg",
    "--now",
    "2026-12-13",
    "--versions",
    "1",
    "--out",
    "table",
  );
  assert.equal(result.status, 0, result.stderr);
  const [row] = JSON.parse(read("table")).rows;
  assert.equal(row.source.accessedAt, "2026-12-13");
  assert.equal(row.releases.length, 1);
  assert.match(JSON.stringify(row.releases), /1\.1\.0/);
});
