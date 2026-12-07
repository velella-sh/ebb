import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  evidenceCoverage,
  officialDocument,
  renderSourceCoverage,
  singleSourceReason,
  sourceIndependence,
} from "../../tools/source-independence.js";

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

    const ok = await run(process.execPath, ["dist/tools/source-independence.js", "2026-12-07", root]);
    assert.equal(JSON.parse(ok.stdout).totals.rules, 4);
    await assert.rejects(run(process.execPath, ["dist/tools/source-independence.js", "bogus", root]), /YYYY-MM-DD/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
