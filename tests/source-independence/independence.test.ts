import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { evidenceCoverage, renderSourceCoverage } from "../../tools/source-independence.js";

function sources(...urls: string[]) {
  return urls.map((url) => ({ url }));
}

test("independence ignores fragments, query strings, and trailing slashes", () => {
  assert.deepEqual(
    evidenceCoverage(sources("https://vendor.example/policy/#eol", "https://vendor.example/policy?q=2#support")),
    { independent: 1, citesAggregator: false },
  );
});

test("npm metadata, PyPI project status, Packagist metadata, and GitHub blob/raw views count once", () => {
  assert.deepEqual(
    evidenceCoverage(
      sources(
        "https://www.npmjs.com/package/@foo/bar",
        "https://registry.npmjs.org/@foo%2Fbar/latest",
        "https://pypi.org/project/My_Package/#history",
        "https://pypi.org/simple/my-package/",
        "https://packagist.org/packages/Vendor/Pkg",
        "https://repo.packagist.org/p2/vendor/pkg.json",
        "https://github.com/org/repo/blob/main/schedule.json",
        "https://raw.githubusercontent.com/org/repo/main/schedule.json",
      ),
    ),
    { independent: 4, citesAggregator: false },
  );
});

test("distinct official documents count separately and aggregator subdomains never count", () => {
  assert.deepEqual(
    evidenceCoverage(
      sources(
        "https://vendor.example/policy",
        "https://vendor.example/release/123",
        "https://endoflife.date/example",
        "https://en.wikipedia.org/wiki/Example",
        "https://repology.org/project/example",
        "https://www.wikidata.org/wiki/Q1",
        "not a URL",
        "http://vendor.example/insecure",
        "https://user@vendor.example/credentialed",
      ),
    ),
    { independent: 2, citesAggregator: true },
  );
});

test("documentation about registry flag semantics cannot corroborate a specific project", () => {
  assert.deepEqual(
    evidenceCoverage(
      sources(
        "https://pypi.org/project/an-example/",
        "https://packaging.python.org/specifications/project-status-markers/#archived",
        "https://go.dev/ref/mod#go-mod-file-module-deprecation",
        "https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
      ),
    ),
    { independent: 1, citesAggregator: false },
  );
});

test("trust page table is generated from the committed baseline and any committed after report", async () => {
  const baseline = JSON.parse(await readFile("metrics/sources/baseline-2026-12.json", "utf8"));
  const after = await readFile("metrics/sources/after-0.2.2.json", "utf8").then(
    (source) => JSON.parse(source),
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    },
  );
  const page = await readFile("docs/verify.md", "utf8");
  const actual = /<!-- source-independence: start -->\n([\s\S]*?)\n<!-- source-independence: end -->/u.exec(page)?.[1];
  assert.equal(actual, renderSourceCoverage(baseline, after));
});
