import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { RegistryV2 } from "../../src/registry.js";
import { npmDeprecationCoverage } from "../../tools/coverage/npm-deprecated.js";
import { packageMetadataUrl } from "../../tools/importers/npm.js";
import { npmSelectionImporter } from "../../tools/importers/npm-versions.js";
import { runImporter } from "../../tools/importers/run.js";
import { ImporterError } from "../../tools/importers/types.js";

test("coverage uses the picked names, exact latest observations and every observed version of a major range", async () => {
  const request = {
    name: "request",
    "dist-tags": { latest: "2.88.2" },
    versions: { "2.88.1": { deprecated: "gone" }, "2.88.2": { deprecated: "gone" } },
  };
  const glob = {
    name: "glob",
    "dist-tags": { latest: "11.0.0" },
    versions: { "7.0.0": { deprecated: "legacy" }, "7.1.0": { deprecated: "legacy" }, "11.0.0": {} },
  };
  const context = {
    now: new Date("2026-12-05"),
    async fetchText(url: string) {
      if (url === packageMetadataUrl("request")) return JSON.stringify(request);
      if (url === packageMetadataUrl("glob")) return JSON.stringify(glob);
      throw new ImporterError("HTTP 404");
    },
  };
  const candidates = ["request", "glob"];
  const [latest, versions] = await Promise.all([
    runImporter(npmSelectionImporter("latest", candidates), context),
    runImporter(npmSelectionImporter("versions", candidates), context),
  ]);
  const registry = JSON.parse(await readFile("registry/npm.json", "utf8")) as RegistryV2;
  const rule = registry.rules.find(({ id }) => id === "npm.package.request.deprecated")!;
  const selection = {
    requestedAt: "2026-12-05",
    window: { start: "2026-11-28", end: "2026-12-04" },
    packages: candidates.map((name, index) => ({ name, rank: index + 1, weeklyDownloads: 100 - index })),
  };
  const report = npmDeprecationCoverage(selection, latest, versions, [
    { ...rule, replacements: [{ purl: "pkg:npm/ky", kind: "alternative", name: "ky" }] },
    { ...versions.rules[0]!, vers: "vers:npm/7.1.0" },
  ]);
  assert.deepEqual(report, {
    selectionDate: "2026-12-05",
    downloadWindow: selection.window,
    observedAt: "2026-12-05",
    selected: 2,
    deprecatedAtLatest: 1,
    covered: 1,
    percentCovered: 100,
    coveredWithStructuredReplacement: 1,
    deprecatedMajorRanges: 1,
    coveredMajorRanges: 0,
  });
});
