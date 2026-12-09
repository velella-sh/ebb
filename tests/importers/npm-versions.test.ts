import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { execute, runImporter } from "../../tools/importers/run.js";
import {
  deprecatedMajorRanges,
  npmSelectionImporter,
  NPM_INSTALL_V1,
  type NpmPackument,
} from "../../tools/importers/npm-versions.js";
import { packageMetadataUrl, registryUrl } from "../../tools/importers/npm.js";
import { ImporterError } from "../../tools/importers/types.js";

const recording = "tests/importers/recordings/npm-deprecated-versions.json";
const { responses } = JSON.parse(await readFile(recording, "utf8")) as {
  responses: { url: string; body: string }[];
};
const packages = Object.fromEntries(
  responses.map(({ url, body }) => [new URL(url).pathname.slice(1), JSON.parse(body) as NpmPackument]),
);

test("actual registry observations keep complete majors, gaps and partially deprecated majors distinct", () => {
  assert.deepEqual(
    deprecatedMajorRanges(packages.glob!).map(({ vers, version }) => ({ vers, version })),
    [{ vers: "vers:npm/>=1.1.0|<=11.1.0", version: "11.1.0" }],
  );
  assert.deepEqual(
    deprecatedMajorRanges(packages.rimraf!).map(({ firstMajor, lastMajor }) => [firstMajor, lastMajor]),
    [[1, 3]],
  );
  assert.deepEqual(
    deprecatedMajorRanges(packages.uuid!).map(({ firstMajor, lastMajor }) => [firstMajor, lastMajor]),
    [
      [0, 3],
      [7, 10],
    ],
  );
  assert.deepEqual(deprecatedMajorRanges({ versions: { "1.0.0-rc.1": { deprecated: "preview" }, "1.0.0": {} } }), []);
});

test("an unflagged prerelease within a deprecated stable major is excluded from the draft range", () => {
  const [range] = deprecatedMajorRanges({
    versions: {
      "1.0.0": { deprecated: "old" },
      "1.1.0-beta.0": {},
      "1.1.0": { deprecated: "old" },
    },
  });
  assert.equal(range?.vers, "vers:npm/>=1.0.0|!=1.1.0-beta.0|<=1.1.0");
});

test("selected npm rules preserve publisher messages, check successors, and leave evidence pending", async () => {
  const message = "Use @eslint/config-array instead";
  const old = "@humanwhocodes/config-array";
  const replies: Record<string, unknown> = {
    [packageMetadataUrl(old)]: {
      name: old,
      "dist-tags": { latest: "1.0.0" },
      versions: { "1.0.0": { deprecated: message } },
    },
    [registryUrl("@eslint/config-array")]: { name: "@eslint/config-array", version: "1.0.0" },
    [packageMetadataUrl("request")]: {
      name: "request",
      "dist-tags": { latest: "2.0.0" },
      versions: { "1.0.0": {}, "2.0.0": { deprecated: "gone" } },
    },
  };
  const result = await runImporter(npmSelectionImporter("latest", [old, "request"]), {
    now: new Date("2026-12-05"),
    async fetchText(url, options) {
      if (!url.endsWith("/latest")) assert.equal(options?.accept, NPM_INSTALL_V1);
      if (!replies[url]) throw new ImporterError("HTTP 404");
      return JSON.stringify(replies[url]);
    },
  });
  assert.deepEqual(result.observedPurls, ["pkg:npm/%40humanwhocodes/config-array", "pkg:npm/request"]);
  const selected = result.rules.find((rule) => rule.purl === "pkg:npm/%40humanwhocodes/config-array")!;
  assert.equal(selected.summary, message);
  assert.equal(selected.vers, "vers:npm/1.0.0");
  assert.equal(selected.replacements?.[0]?.purl, "pkg:npm/%40eslint/config-array");
  assert.equal(selected.provenance.reviewer, "ebb-importer");
  assert.equal(selected.sources[0]?.archiveUrl, undefined);
  assert.equal(selected.deadline, undefined);
  assert.equal(result.rules.find((rule) => rule.purl === "pkg:npm/request")?.vers, "vers:npm/2.0.0");
});

test("selected version importer emits stable draft ids and omits the latest-flag path", async () => {
  const result = await execute(npmSelectionImporter("versions", ["glob", "rimraf", "uuid"]), { replay: recording });
  assert.deepEqual(
    result.rules.map(({ id }) => id),
    [
      "npm.package.glob.major-1.deprecated",
      "npm.package.rimraf.major-1.deprecated",
      "npm.package.uuid.major-0.deprecated",
      "npm.package.uuid.major-7.deprecated",
    ],
  );
  assert.ok(result.rules.every((rule) => rule.deadline === undefined));
});

test("collapses adjacent majors only when notices agree and skips a lone stable patch", () => {
  const ranges = deprecatedMajorRanges({
    versions: {
      "1.0.0": { deprecated: "First notice" },
      "1.0.1": { deprecated: "First notice" },
      "2.0.0": { deprecated: "First notice" },
      "3.0.0": { deprecated: "Different notice" },
      "3.0.1": { deprecated: "Different notice" },
      "4.0.1": { deprecated: "Lone patch" },
      "5.0.0": {},
    },
  });
  assert.deepEqual(
    ranges.map(({ firstMajor, lastMajor }) => [firstMajor, lastMajor]),
    [
      [1, 2],
      [3, 3],
    ],
  );
});
