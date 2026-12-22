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
    [
      [1, 3],
      [4, 4],
    ],
  );
  assert.deepEqual(
    deprecatedMajorRanges(packages.rimraf!).map(({ vers }) => vers),
    ["vers:npm/>=1.0.0|<=3.0.2", "vers:npm/>=4.0.0|<=4.3.0"],
  );
  assert.deepEqual(
    deprecatedMajorRanges(packages.uuid!).map(({ firstMajor, lastMajor }) => [firstMajor, lastMajor]),
    [
      [0, 3],
      [7, 10],
    ],
  );
  assert.deepEqual(
    deprecatedMajorRanges({ versions: { "1.0.0-rc.1": { deprecated: "preview" }, "1.0.0": {} } }).map(
      ({ vers, version, message }) => ({ vers, version, message }),
    ),
    [{ vers: "vers:npm/1.0.0-rc.1", version: "1.0.0-rc.1", message: "preview" }],
  );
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
      "npm.package.rimraf.major-4.deprecated",
      "npm.package.uuid.major-0.deprecated",
      "npm.package.uuid.major-7.deprecated",
    ],
  );
  assert.ok(result.rules.every((rule) => rule.deadline === undefined));
});

test("collapses adjacent majors only when notices agree and keeps a lone stable patch as an exact version", () => {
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
      [4, 4],
    ],
  );
  assert.equal(ranges[2]?.vers, "vers:npm/4.0.1");
  assert.deepEqual(ranges[2]?.versions, ["4.0.1"]);
});

test("one npm scan writes separate evidence and status files for latest and versioned flags", async (t) => {
  const { toolWorkspace } = await import("../tool-workspace.js");
  const { write, read, run } = toolWorkspace(t);
  const selection = JSON.parse(await readFile("tools/importers/selection/npm-top.json", "utf8"));
  selection.packages = selection.packages.slice(0, 1);
  write("selection", JSON.stringify(selection));
  write(
    "offline.mjs",
    `globalThis.fetch=async url=>{
 if(String(url).includes("replicate."))return Response.json({update_seq:1});
 const name=decodeURIComponent(new URL(url).pathname.slice(1));
 return Response.json({name,"dist-tags":{latest:"1.0.0"},versions:{"1.0.0":{name,version:"1.0.0"}}});
 };`,
  );
  const result = run("importers/npm-versions", "--selection", "selection", "--mode", "both", "--out", "output");
  assert.equal(result.status, 0, result.stderr);
  for (const importer of ["npm-deprecated", "npm-deprecated-versions"]) {
    const prefix = "output/" + importer + "/";
    assert.equal(read(prefix + "generation-status"), "success\n");
    assert.equal(JSON.parse(read(prefix + "source.json")).importer, importer);
    assert.deepEqual(JSON.parse(read(prefix + "registry-evidence.json")).responses, []);
  }
});

test("latest npm replacement cannot cover versions naming a different successor", async () => {
  const result = await runImporter(npmSelectionImporter("latest", ["demo"]), {
    now: new Date("2026-12-19"),
    async fetchText(url) {
      if (url !== packageMetadataUrl("demo")) throw new ImporterError("HTTP 404");
      return JSON.stringify({
        name: "demo",
        "dist-tags": { latest: "2.0.0" },
        versions: {
          "1.0.0": { deprecated: "Use first instead" },
          "2.0.0": { deprecated: "Use second instead" },
        },
      });
    },
  });
  assert.equal(result.rules.length, 0);
  assert.match(result.notes.join(" "), /disagree about the replacement/);
});
