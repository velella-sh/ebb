import assert from "node:assert/strict";
import { readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { test } from "node:test";
import {
  evidenceCoverage,
  renderSourceCoverage,
  officialDocument,
  singleSourceReason,
  sourceIndependence,
} from "../../tools/sources/source-independence.js";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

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

const run = promisify(execFile);

test("officialDocument normalises registry pages and rejects unusable citations", () => {
  assert.equal(officialDocument("https://www.npmjs.com/package/@scope/pkg/v/1.0.0"), "npm:@scope/pkg");
  assert.equal(officialDocument("https://registry.npmjs.org/left-pad"), "npm:left-pad");
  assert.equal(
    officialDocument("https://www.npmjs.com/package/bad%E0%A4%A"),
    "https://www.npmjs.com/package/bad%E0%A4%A",
  );
  assert.equal(officialDocument("https://packagist.org/packages/Vendor/Pkg"), "packagist:vendor/pkg");
  assert.equal(officialDocument("https://repo.packagist.org/p2/vendor/pkg~dev.json"), "packagist:vendor/pkg");
  assert.equal(officialDocument("https://pypi.org/simple/Some_Pkg/"), "pypi:some-pkg");
  assert.equal(
    officialDocument("https://github.com/o/r/blob/main/README.md"),
    "https://raw.githubusercontent.com/o/r/main/README.md",
  );
  assert.equal(officialDocument("https://go.dev/ref/mod"), undefined);
  assert.equal(officialDocument("https://packaging.python.org/en/latest/specifications/file-yanking/"), undefined);
  assert.equal(officialDocument("https://endoflife.date/node"), undefined);
  assert.equal(officialDocument("http://example.com/insecure"), undefined);
  assert.equal(officialDocument("https://user:pw@example.com/x"), undefined);
  assert.equal(officialDocument("not a url"), undefined);
  assert.equal(officialDocument(42), undefined);
});

test("evidenceCoverage tolerates malformed source lists", () => {
  assert.deepEqual(evidenceCoverage(undefined), { independent: 0, citesAggregator: false });
  assert.deepEqual(evidenceCoverage([null, "x", { nourl: 1 }, { url: "bad" }, { url: "https://en.wikipedia.org/x" }]), {
    independent: 0,
    citesAggregator: true,
  });
});

test("singleSourceReason accepts only exact reason and note objects", () => {
  assert.equal(singleSourceReason({ reason: "sole-publisher", note: "only vendor" }), "sole-publisher");
  assert.equal(singleSourceReason({ reason: "second-source-unavailable", note: "n" }), "second-source-unavailable");
  assert.equal(singleSourceReason(null), undefined);
  assert.equal(singleSourceReason("x"), undefined);
  assert.equal(singleSourceReason({ reason: "sole-publisher" }), undefined);
  assert.equal(singleSourceReason({ note: "x" }), undefined);
  assert.equal(singleSourceReason({ reason: "sole-publisher", note: "  " }), undefined);
  assert.equal(singleSourceReason({ reason: "sole-publisher", note: 1 }), undefined);
  assert.equal(singleSourceReason({ reason: "other", note: "x" }), undefined);
  assert.equal(singleSourceReason({ reason: "sole-publisher", note: "x", extra: 1 }), undefined);
});

async function fixtureRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "ebb-independence-"));
  await mkdir(join(root, "registry"));
  const rules = [
    { id: "none", sources: [] },
    { id: "one", sources: [{ url: "https://example.com/a" }], singleSource: { reason: "sole-publisher", note: "n" } },
    {
      id: "two",
      sources: [
        { url: "https://example.com/a" },
        { url: "https://example.org/b" },
        { url: "https://endoflife.date/x" },
      ],
    },
  ];
  await writeFile(join(root, "registry", "demo.json"), JSON.stringify({ rules }));
  await writeFile(join(root, "registry", "other.json"), JSON.stringify({ rules: [rules[0]] }));
  return root;
}

test("sourceIndependence aggregates per-registry counts and validates the day", async () => {
  const root = await fixtureRoot();
  try {
    await assert.rejects(sourceIndependence(root, "tomorrow"), /YYYY-MM-DD/);
    const report = await sourceIndependence(root, "2026-12-07");
    assert.equal(report.totals.rules, 4);
    assert.equal(report.totals.noIndependent, 2);
    assert.equal(report.totals.oneIndependent, 1);
    assert.equal(report.totals.twoOrMoreIndependent, 1);
    assert.equal(report.totals.citesAggregator, 1);
    assert.equal(report.totals.singleSourceReasons["sole-publisher"], 1);
    assert.deepEqual(
      report.registries.map(({ file }) => file),
      ["demo.json", "other.json"],
    );
    const table = renderSourceCoverage(report, { ...report, checkedAt: "2026-12-08" });
    assert.match(table, /After \(2026-12-08\)/);
    assert.match(renderSourceCoverage(report), /^\| Coverage \| Baseline \(2026-12-07\) \|/);

    const ok = await run(process.execPath, ["dist/tools/sources/source-independence.js", "2026-12-07", root]);
    assert.equal(JSON.parse(ok.stdout).totals.rules, 4);
    await assert.rejects(
      run(process.execPath, ["dist/tools/sources/source-independence.js", "bogus", root]),
      /YYYY-MM-DD/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
