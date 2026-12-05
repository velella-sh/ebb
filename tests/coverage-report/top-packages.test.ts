import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { renderCoverageCard } from "../../tools/coverage/card.js";
import { renderGaps } from "../../tools/coverage/gaps.js";
import { buildCoverage, renderCoverage } from "../../tools/coverage/report.js";
import { parseFlag, readPublic, type FlagObservation } from "../../tools/coverage/top-flags.js";
import { snapshot, type TopList } from "../../tools/coverage/top-lists.js";
import { coversPackage, measureRegistry } from "../../tools/coverage/top-packages.js";
import { rule } from "./fixture.js";

const checkedAt = "2026-12-05T05:10:00.000Z";
const date = checkedAt.slice(0, 10);
const fixture = (name: string) => readFile(`tests/fixtures/top-packages/${name}`, "utf8");

test("recorded ranking snapshots have deterministic normalized names and source digests", async () => {
  for (const [registry, file, first] of [
    ["npm", "npm-top-50.json", "minimatch"],
    ["pypi", "pypi-top-50.json", "boto3"],
  ] as const) {
    const raw = await fixture(file);
    const url = `https://example.test/${file}`;
    const snapshot1 = snapshot(registry, raw, url, date, checkedAt, 50);
    const snapshot2 = snapshot(registry, raw, url, date, checkedAt, 50);
    assert.deepEqual(snapshot1, snapshot2);
    assert.equal(snapshot1.packages.length, 50);
    assert.deepEqual(snapshot1.packages[0], { name: first, rank: 1 });
    assert.equal(snapshot1.sha256, createHash("sha256").update(raw).digest("hex"));
    assert.throws(() => snapshot(registry, raw, url, date, checkedAt, 51), /50 unique packages/u);
    if (registry === "npm") assert.ok(snapshot1.packages.some(({ name }) => name.startsWith("@")));
  }

  const raw = JSON.stringify({ rows: [{ project: "Some.Name" }, { project: "some_name" }, { project: "Next" }] });
  assert.deepEqual(snapshot("pypi", raw, "https://example.test/pypi", date, checkedAt, 2).packages, [
    { name: "some-name", rank: 1 },
    { name: "next", rank: 2 },
  ]);
});

test("recorded npm/PyPI manifests supply only official flags", async () => {
  for (const [registry, name, file, status] of [
    ["npm", "request", "npm-deprecated.json", "deprecated"],
    ["npm", "is-number", "npm-active.json", undefined],
    ["pypi", "pyinj", "pypi-archived.json", "archived"],
    ["pypi", "boto3", "pypi-active.json", undefined],
  ] as const) {
    const url = `https://example.test/${name}`;
    const result = parseFlag(registry, { name, rank: 1 }, url, {
      body: await fixture(file),
      fetchedAt: checkedAt,
      status: 200,
    });
    assert.equal(result.flag?.status, status);
    assert.equal(result.url, url);
    assert.equal(result.checkedAt, checkedAt);
  }
  assert.equal(
    parseFlag("pypi", { name: "missing", rank: 1 }, "https://example.test/missing", {
      body: "",
      fetchedAt: checkedAt,
      status: 404,
    }).unavailable,
    "not-found",
  );
});

test("an interrupted registry response identifies the URL", async (t) => {
  const damaged = new Response(
    new ReadableStream({
      start(controller) {
        controller.error(new Error("broken stream"));
      },
    }),
  );
  t.mock.method(globalThis, "fetch", async () => damaged);
  await assert.rejects(
    readPublic("https://registry.example/top"),
    /response body from https:\/\/registry.example\/top/u,
  );
});

test("flagged denominator, range-aware matching, gap rows and card numbers agree", async () => {
  const evidence = "https://registry.npmjs.org/request/latest";
  const list: TopList = {
    registry: "npm",
    sourceUrl: "https://example.test/npm",
    sourceDate: date,
    fetchedAt: checkedAt,
    sha256: "a".repeat(64),
    packages: [
      { rank: 1, name: "request" },
      { rank: 2, name: "inflight" },
      { rank: 3, name: "missing" },
    ],
  };
  const observations: FlagObservation[] = [
    {
      ...list.packages[0]!,
      url: evidence,
      checkedAt,
      version: "2.88.2",
      flag: { status: "deprecated", text: "retired" },
    },
    {
      ...list.packages[1]!,
      url: "https://registry.npmjs.org/inflight/latest",
      checkedAt,
      version: "1.0.6",
      flag: { status: "deprecated", text: "obsolete" },
    },
    { ...list.packages[2]!, url: "https://registry.npmjs.org/missing/latest", checkedAt, unavailable: "not-found" },
  ];
  const rules = [rule("request", { purl: "pkg:npm/request", vers: "vers:npm/2.88.2" })];
  assert.ok(coversPackage(rules, "pkg:npm/request", "2.88.2"));
  assert.equal(coversPackage(rules, "pkg:npm/request", "2.88.1"), false);
  assert.equal(coversPackage(rules, "pkg:npm/request"), false);
  const npm = measureRegistry(list, observations, rules);
  const pypi = measureRegistry({ ...list, registry: "pypi", packages: [], sha256: "b".repeat(64) }, [], rules);
  assert.deepEqual([npm.checked, npm.unavailable, npm.flagged, npm.covered, npm.percentage], [3, 1, 2, 1, 50]);
  assert.equal(pypi.percentage, null);
  const metrics = { date, dataVersion: "2026.12.04", checkout: "c".repeat(40), registries: [npm, pypi] };
  const coverage = buildCoverage({
    asOf: date,
    dataVersion: metrics.dataVersion,
    checkout: metrics.checkout,
    bundleSha256: "0".repeat(64),
    lockSha256: "1".repeat(64),
    rules,
    runtimes: [],
    freshness: {},
    sourceLock: {},
    topPackages: metrics,
  });
  const gap = coverage.gaps.entries.find(({ kind }) => kind === "flagged-top-package");
  assert.equal(gap?.component, "pkg:npm/inflight");
  assert.equal(gap?.evidence, observations[1]!.url);
  for (const page of [renderCoverage(coverage, []), renderGaps(coverage.gaps, date, metrics.dataVersion, metrics)]) {
    assert.match(page, /npm: 1 of 2 flagged packages covered \(50\.0%\)/u);
    assert.match(page, /PyPI: 0 of 0 flagged packages covered \(n\/a\)/u);
    assert.ok(page.includes(npm.snapshot.sha256) && page.includes(pypi.snapshot.sha256));
  }
  const card = renderCoverageCard(coverage.headline, await readFile("docs/brand/mark-light.svg", "utf8"), metrics);
  assert.match(card, /Flagged top packages covered: npm 50\.0% · PyPI n\/a/u);
});
