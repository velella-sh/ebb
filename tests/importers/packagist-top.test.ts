import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import { packagistCoverage } from "../../tools/coverage/packagist-abandoned.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { PACKAGIST_LIST_URL } from "../../tools/importers/packagist-list.js";
import {
  getPackagistSelection,
  PACKAGIST_SELECTION_FILE,
  PACKAGIST_TOP_URL,
  parseSelection,
} from "../../tools/importers/selection/packagist-top.js";

test("preserves recorded download-rank order across pages independently of stars and lifetime downloads", async () => {
  const recording = await readRecording("tests/importers/recordings/packagist-top.json");
  const pages = recording.responses
    .slice(0, 2)
    .map((response) => JSON.parse(response.body ?? "") as { packages: { name: string; downloads: number }[] });
  const ranked = pages.flatMap((page) => page.packages);
  const expectedRequests = [PACKAGIST_TOP_URL, `${PACKAGIST_TOP_URL}&page=2`, PACKAGIST_LIST_URL];
  const requests: string[] = [];
  const replay = replayContext(recording);
  const selection = await getPackagistSelection(
    {
      now: replay.now,
      async fetchText(url, options) {
        requests.push(url);
        return replay.fetchText(url, options);
      },
    },
    2,
  );
  assert.deepEqual(requests, expectedRequests);
  assert.deepEqual(
    selection.names,
    ranked.map(({ name }) => name),
  );
  assert.equal(selection.lastDownloads, ranked.at(-1)?.downloads);
  assert.equal(selection.date, "2026-12-05");
  assert.throws(
    () => parseSelection({ ...selection, names: Array(200).fill(selection.names[0]) }, 200),
    /Invalid Packagist/,
  );
});

test("committed Packagist selection contains exactly 5,000 distinct packages in recorded order", async () => {
  const selection = parseSelection(JSON.parse(await readFile(PACKAGIST_SELECTION_FILE, "utf8")) as unknown);
  assert.equal(selection.names.length, 5000);
  assert.ok(Object.keys(selection.abandoned).length > 0);
});

test("coverage counts only package-wide deprecation and the exact declared successor", () => {
  const selection = parseSelection(
    {
      date: "2026-12-05",
      source: PACKAGIST_TOP_URL,
      lastDownloads: 102,
      names: ["vendor/old", "vendor/partial", "vendor/url"],
      abandoned: {
        "vendor/old": { replacement: "vendor/next", kind: "package" },
        "vendor/partial": {},
        "vendor/url": { replacement: "https://example.com", kind: "url" },
      },
    },
    3,
  );
  const rules = [
    {
      purl: "pkg:composer/vendor/old",
      vers: "vers:composer/*",
      event: "deprecated",
      replacements: [{ purl: "pkg:composer/vendor/next", kind: "successor" }],
    },
    {
      purl: "pkg:composer/vendor/partial",
      vers: "vers:composer/<2.0.0",
      event: "deprecated",
    },
  ] as RegistryV2Rule[];
  assert.deepEqual(packagistCoverage(selection, rules), {
    selectionDate: "2026-12-05",
    selected: 3,
    abandoned: 3,
    covered: 1,
    percentCovered: 33.33,
    namedReplacements: 2,
    packageSuccessors: 1,
    structuredSuccessors: 1,
    uncovered: ["vendor/partial", "vendor/url"],
  });
});

test("weekly Packagist drafts and scheduled refresh writes require explicit opt-in", async () => {
  const [weekly, monthly] = await Promise.all([
    readFile(".github/workflows/importers.yml", "utf8"),
    readFile(".github/workflows/packagist-selection.yml", "utf8"),
  ]);
  assert.match(weekly, /\{"importer":"php-2","ecosystem":"php"\}/);
  const generate = weekly.split("id: generate")[1]?.split("env:")[0];
  const propose = weekly.split("name: Open or update the pull request")[1]?.split("env:")[0];
  for (const guard of [generate, propose]) {
    assert.match(guard ?? "", /matrix\.importer != 'php-2' \|\| vars\.EBB_PACKAGIST_RANKED == 'true'/);
  }
  assert.match(monthly, /if: github\.event_name == 'workflow_dispatch' \|\| vars\.EBB_PACKAGIST_RANKED == 'true'/);
  const monthlyPublish = monthly.split("\n  propose:")[1]?.split("needs: refresh")[0];
  assert.match(monthlyPublish ?? "", /github\.event_name == 'schedule'\s+&& vars\.EBB_PACKAGIST_RANKED == 'true'/);
  assert.match(monthly, /contents: read/);
  assert.match(monthly, /gh pr create --head "\$branch" --base "\$DEFAULT_BRANCH"/);
});
