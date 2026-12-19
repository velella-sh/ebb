import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { test, afterEach, describe } from "node:test";
import { renderCoverageCard } from "../../tools/coverage/card.js";
import { renderGaps } from "../../tools/coverage/gaps.js";
import { buildCoverage, renderCoverage } from "../../tools/coverage/report.js";
import { parseFlag, readPublic, type FlagObservation, scanFlags } from "../../tools/coverage/top-flags.js";
import { snapshot, type TopList, fetchTopList } from "../../tools/coverage/top-lists.js";
import {
  coversPackage,
  measureRegistry,
  newestTopPackages,
  percentLabel,
  registryLabel,
  renderTopPackages,
  type TopPackageMetrics,
  type TopPackageResult,
} from "../../tools/coverage/top-packages.js";
import { rule } from "./fixture.js";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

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

describe("top packages scenarios", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  type Reply = Response | Error | (() => Response);
  function stub(handler: (url: string, init?: RequestInit) => Reply | Promise<Reply>): string[] {
    const urls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      urls.push(url);
      const reply = await handler(url, init);
      if (reply instanceof Error) throw reply;
      return typeof reply === "function" ? reply() : reply;
    }) as typeof fetch;
    return urls;
  }

  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

  test("readPublic sends the accept header, passes 404 only when allowed and reports other statuses", async () => {
    let seen: RequestInit | undefined;
    stub((_url, init) => {
      seen = init;
      return new Response("body", { status: 404 });
    });
    const missing = await readPublic("https://example.test/a", "application/json", true);
    assert.equal(missing.status, 404);
    assert.equal(missing.body, "body");
    assert.deepEqual(seen?.headers, { Accept: "application/json" });
    assert.equal(seen?.redirect, "error");
    await assert.rejects(readPublic("https://example.test/a"), /HTTP 404 for https:\/\/example\.test\/a\./u);

    stub(() => new Response("{}", { status: 403 }));
    await assert.rejects(readPublic("https://example.test/b", undefined, true), /HTTP 403/u);

    stub(() => new Response("fine"));
    const ok = await readPublic("https://example.test/c");
    assert.equal(ok.body, "fine");
    assert.match(ok.fetchedAt, /^\d{4}-\d{2}-\d{2}T/u);
  });

  test("readPublic retries throttling, server errors and network failures, then gives up", {
    timeout: 30_000,
  }, async () => {
    const run = async (replies: Reply[], url: string) => {
      let calls = 0;
      const handler = () => {
        const reply = replies[Math.min(calls, replies.length - 1)]!;
        calls++;
        return reply;
      };
      return { handler, calls: () => calls, url };
    };

    // Each scenario uses its own URL so one shared fetch stub can serve them concurrently.
    const scenarios = {
      flaky: await run([new Response("x", { status: 500 }), new Response("recovered")], "https://example.test/flaky"),
      throttled: await run(
        [new Response("x", { status: 429, headers: { "retry-after": "0" } }), new Response("after throttle")],
        "https://example.test/throttled",
      ),
      dated: await run(
        [
          new Response("x", { status: 503, headers: { "retry-after": new Date(Date.now() - 60_000).toUTCString() } }),
          new Response("after date"),
        ],
        "https://example.test/dated",
      ),
      junk: await run(
        [new Response("x", { status: 503, headers: { "retry-after": "soon" } }), new Response("after junk")],
        "https://example.test/junk",
      ),
      network: await run(
        [new TypeError("socket"), new TypeError("socket"), new TypeError("socket")],
        "https://example.test/network",
      ),
      exhausted: await run([new Response("x", { status: 500 })], "https://example.test/exhausted"),
    };
    stub((url) => {
      const scenario = Object.values(scenarios).find((entry) => entry.url === url)!;
      return scenario.handler();
    });
    const [flaky, throttled, dated, junk, network, exhausted] = await Promise.allSettled([
      readPublic(scenarios.flaky.url),
      readPublic(scenarios.throttled.url),
      readPublic(scenarios.dated.url),
      readPublic(scenarios.junk.url),
      readPublic(scenarios.network.url),
      readPublic(scenarios.exhausted.url),
    ]);
    assert.equal(flaky.status === "fulfilled" && flaky.value.body, "recovered");
    assert.equal(throttled.status === "fulfilled" && throttled.value.body, "after throttle");
    assert.equal(dated.status === "fulfilled" && dated.value.body, "after date");
    assert.equal(junk.status === "fulfilled" && junk.value.body, "after junk");
    assert.equal(scenarios.flaky.calls(), 2);
    assert.equal(network.status, "rejected");
    assert.match(
      String((network as PromiseRejectedResult).reason),
      /Request failed for https:\/\/example\.test\/network\./u,
    );
    assert.equal(scenarios.network.calls(), 3);
    assert.equal(exhausted.status, "rejected");
    assert.match(String((exhausted as PromiseRejectedResult).reason), /HTTP 500/u);
    assert.equal(scenarios.exhausted.calls(), 3);
  });

  test("readPublic refuses an unreasonable Retry-After and surfaces unreadable bodies", async () => {
    stub(() => new Response("x", { status: 429, headers: { "retry-after": "500" } }));
    await assert.rejects(readPublic("https://example.test/slow"), /Retry-After exceeds 120 seconds/u);

    globalThis.fetch = (async () =>
      ({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: async () => {
          throw new Error("broken stream");
        },
      }) as unknown as Response) as typeof fetch;
    await assert.rejects(
      readPublic("https://example.test/body"),
      /Could not read the response body from https:\/\/example\.test\/body\./u,
    );
  });

  const entry = { name: "left-pad", rank: 1 };
  const reply = (body: unknown, status = 200) => ({ body: JSON.stringify(body), status, fetchedAt: checkedAt });

  test("parseFlag handles missing packages, name mismatches and malformed manifests", () => {
    assert.equal(parseFlag("npm", entry, "u", reply("", 404)).unavailable, "not-found");
    assert.throws(
      () => parseFlag("npm", entry, "u", reply({ name: "other", version: "1.0.0" })),
      /Unexpected package name/u,
    );
    assert.throws(() => parseFlag("npm", entry, "u", reply({ version: "1.0.0" })), /Unexpected package name/u);
    assert.throws(() => parseFlag("npm", entry, "u", reply([])), /Invalid JSON at u\./u);
    assert.throws(() => parseFlag("npm", entry, "u", reply(null)), /Invalid JSON at u\./u);
    assert.throws(() => parseFlag("npm", entry, "u", reply({ name: "left-pad" })), /Missing latest version/u);
    assert.throws(
      () => parseFlag("npm", entry, "u", reply({ name: "left-pad", version: "" })),
      /Missing latest version/u,
    );
    const active = parseFlag("npm", entry, "u", reply({ name: "Left-Pad", version: "1.0.0", deprecated: "   " }));
    assert.equal(active.flag, undefined);
    assert.equal(active.version, "1.0.0");
    const deprecated = parseFlag(
      "npm",
      entry,
      "u",
      reply({ name: "left-pad", version: "1.0.0", deprecated: " use x " }),
    );
    assert.deepEqual(deprecated.flag, { status: "deprecated", text: "use x" });
  });

  test("parseFlag maps PyPI project status to flags, active projects and unreported states", () => {
    const project = { name: "my-pkg", rank: 3 };
    const status = (value: unknown) =>
      parseFlag("pypi", project, "u", reply({ name: "My_Pkg", "project-status": value }));
    assert.equal(status({ status: "active" }).flag, undefined);
    assert.equal(status({ status: "active" }).unavailable, undefined);
    assert.equal(status(undefined).unavailable, "no-status");
    assert.equal(status({ status: "mystery" }).unavailable, "no-status");
    assert.deepEqual(status({ status: "archived", reason: " done " }).flag, { status: "archived", text: "done" });
    assert.deepEqual(status({ status: "quarantined", reason: 7 }).flag, { status: "quarantined", text: "quarantined" });
    assert.deepEqual(status({ status: "deprecated" }).flag, { status: "deprecated", text: "deprecated" });
  });

  const listOf = (registry: "npm" | "pypi", names: string[]): TopList => ({
    registry,
    sourceUrl: "https://example.test/list.json",
    sourceDate: "2026-12-01",
    fetchedAt: checkedAt,
    sha256: "0".repeat(64),
    packages: names.map((name, index) => ({ name, rank: index + 1 })),
  });

  test("scanFlags reads npm deprecation flags in groups and keeps the ranking order", async () => {
    const names = ["a", "b", "@s/c", "d", "e"];
    const urls = stub((url) => {
      if (url.endsWith("/b/latest")) return json({}, 404);
      const name = decodeURIComponent(url.slice("https://registry.npmjs.org/".length, -"/latest".length));
      return json({ name, version: "2.0.0", ...(name === "d" ? { deprecated: "gone" } : {}) });
    });
    const observed = await scanFlags(listOf("npm", names));
    assert.deepEqual(
      observed.map((item) => item.name),
      names,
    );
    assert.equal(observed[1]?.unavailable, "not-found");
    assert.deepEqual(observed[3]?.flag, { status: "deprecated", text: "gone" });
    assert.equal(urls.length, 5);
  });

  test("scanFlags resolves PyPI project flags and the latest exposed release", { timeout: 15_000 }, async () => {
    const status: Record<string, string> = { arch: "archived", gone: "archived", dep: "deprecated", fine: "active" };
    const urls = stub((url) => {
      const simple = /\/simple\/([^/]+)\/$/u.exec(url);
      if (simple) return json({ name: simple[1], "project-status": { status: status[simple[1]!], reason: "reason" } });
      const detail = /\/pypi\/([^/]+)\/json$/u.exec(url)!;
      if (detail[1] === "gone") return json({}, 404);
      return json({ info: { name: detail[1], version: "3.1.4" } });
    });
    const observed = await scanFlags(listOf("pypi", ["arch", "gone", "dep", "fine"]));
    assert.equal(observed[0]?.version, "3.1.4");
    assert.equal(observed[0]?.versionUrl, "https://pypi.org/pypi/arch/json");
    assert.match(observed[0]?.versionCheckedAt ?? "", /^\d{4}-/u);
    assert.equal(observed[1]?.version, undefined);
    assert.equal(observed[1]?.flag?.status, "archived");
    assert.equal(observed[2]?.version, "3.1.4");
    assert.equal(observed[3]?.flag, undefined);
    assert.equal(urls.filter((url) => url.includes("/pypi/")).length, 3);
  });

  test("scanFlags rejects PyPI version metadata that does not describe the project", async () => {
    for (const info of [
      { name: "other", version: "1.0.0" },
      { name: "bad", version: "" },
      { version: "1" },
      undefined,
    ]) {
      stub((url) =>
        url.includes("/simple/")
          ? json({ name: "bad", "project-status": { status: "deprecated" } })
          : json(info === undefined ? {} : { info }),
      );
      await assert.rejects(scanFlags(listOf("pypi", ["bad"])), /Invalid project version metadata/u);
    }
  });
  const sha40 = "a".repeat(40);

  test("fetchTopList pins the newest commit and snapshots the ranking from that revision", async () => {
    for (const [registry, file, repo, first] of [
      ["npm", "npm-top-50.json", "ConorsCode/open-dependency-risk", "minimatch"],
      ["pypi", "pypi-top-50.json", "hugovk/top-pypi-packages", "boto3"],
    ] as const) {
      const raw = await fixture(file);
      const urls = stub((url) =>
        url.startsWith("https://api.github.com/")
          ? json([{ sha: sha40, commit: { committer: { date: "2026-12-01T10:00:00Z" } } }])
          : new Response(raw),
      );
      const list = await fetchTopList(registry, 5);
      assert.equal(list.registry, registry);
      assert.equal(list.sourceDate, "2026-12-01");
      assert.equal(list.packages.length, 5);
      assert.equal(list.packages[0]?.name, first);
      assert.match(list.sourceUrl, new RegExp(`raw\\.githubusercontent\\.com/${repo}/${sha40}/`, "u"));
      assert.equal(urls.length, 2);
    }
  });

  test("fetchTopList rejects unusable revisions and unusable rankings", async () => {
    for (const body of [[], [{ sha: "abc", commit: { committer: { date: "2026-12-01" } } }], [{ sha: sha40 }]]) {
      stub(() => json(body));
      await assert.rejects(fetchTopList("npm", 5), /Invalid source revision/u);
    }
    stub((url) =>
      url.startsWith("https://api.github.com/")
        ? json([{ sha: sha40, commit: { committer: { date: "2026-12-01T10:00:00Z" } } }])
        : new Response("[]"),
    );
    await assert.rejects(fetchTopList("npm", 5), /Cannot snapshot ranking from https:\/\/raw\.githubusercontent\.com/u);
  });

  test("snapshot rejects malformed ranking rows", () => {
    const at = (registry: "npm" | "pypi", raw: unknown) =>
      snapshot(registry, JSON.stringify(raw), "https://example.test/x", "2026-12-01", checkedAt, 1);
    assert.throws(() => at("npm", { not: "array" }), /Missing npm ranking rows/u);
    assert.throws(() => at("npm", [{ ecosystem: "npm", name: 5 }]), /Invalid npm ranking row/u);
    assert.throws(() => at("pypi", {}), /Missing PyPI ranking rows/u);
    assert.throws(() => at("pypi", { rows: [{ project: 5 }] }), /Invalid PyPI ranking row/u);
    assert.throws(
      () => snapshot("pypi", JSON.stringify({ rows: [{ project: "ok" }] }), "u", "d", "f", 0),
      /expected at least 0/u,
    );
  });

  const result = (registry: "npm" | "pypi", overrides: Partial<TopPackageResult> = {}): TopPackageResult => ({
    registry,
    snapshot: { registry, sourceUrl: "u", sourceDate: "2026-12-01", fetchedAt: checkedAt, sha256: "b".repeat(64) },
    checked: 10,
    unavailable: 2,
    flagged: 4,
    covered: 3,
    percentage: 75,
    missing: [{ purl: "pkg:npm/x", rank: 1, name: "x", flag: "deprecated", url: "u" }],
    ...overrides,
  });
  const metrics = (date = "2026-12-05"): TopPackageMetrics => ({
    date,
    dataVersion: "2026.12.04",
    checkout: "c".repeat(40),
    registries: [result("npm"), result("pypi")],
  });

  test("labels and the rendered section describe each registry", () => {
    assert.equal(percentLabel(null), "n/a");
    assert.equal(percentLabel(66.666), "66.7%");
    assert.equal(registryLabel("npm"), "npm");
    assert.equal(registryLabel("pypi"), "PyPI");
    const lines = renderTopPackages(metrics());
    assert.equal(lines[0], "## Coverage of flagged top packages");
    assert.match(lines[2] ?? "", /checked on 2026-12-05 UTC against checkout `c{40}`/u);
    assert.match(
      lines.join("\n"),
      /- npm: 3 of 4 flagged packages covered \(75\.0%\)\. Sample: 10 packages, 2 unavailable/u,
    );
    assert.match(lines.join("\n"), /- PyPI: 3 of 4/u);
  });

  test("newestTopPackages picks the newest file on or before the date and validates it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ebb-top-metrics-"));
    try {
      assert.equal(await newestTopPackages(join(dir, "missing"), "2026-12-31"), undefined);
      assert.equal(await newestTopPackages(dir, "2026-12-31"), undefined);
      await writeFile(join(dir, "notes.txt"), "ignored");
      await writeFile(join(dir, "2026-12-05.json"), JSON.stringify(metrics("2026-12-05")));
      await writeFile(join(dir, "2026-12-20.json"), JSON.stringify(metrics("2026-12-20")));
      assert.equal(await newestTopPackages(dir, "2026-12-04"), undefined);
      assert.equal((await newestTopPackages(dir, "2026-12-10"))?.date, "2026-12-05");
      assert.equal((await newestTopPackages(dir, "2026-12-31"))?.date, "2026-12-20");

      const broken = [
        { ...metrics("2026-12-21"), date: "2026-12-22" },
        { ...metrics("2026-12-23"), registries: [result("npm")] },
        { ...metrics("2026-12-24"), registries: [result("pypi"), result("npm")] },
        {
          ...metrics("2026-12-25"),
          registries: [result("npm", { snapshot: { ...result("npm").snapshot, sha256: "short" } }), result("pypi")],
        },
        { ...metrics("2026-12-26"), registries: [result("npm", { covered: 1 }), result("pypi")] },
        { ...metrics("2026-12-27"), registries: [result("npm", { percentage: 10 }), result("pypi")] },
      ];
      for (const item of broken) {
        await writeFile(
          join(dir, `${item.date === "2026-12-22" ? "2026-12-21" : item.date}.json`),
          JSON.stringify(item),
        );
        await assert.rejects(newestTopPackages(dir, "2026-12-31"), /Invalid package coverage metrics in/u);
        await rm(join(dir, `${item.date === "2026-12-22" ? "2026-12-21" : item.date}.json`));
      }

      const noFlags = metrics("2026-12-28");
      noFlags.registries = [result("npm", { flagged: 0, covered: 0, percentage: null, missing: [] }), result("pypi")];
      await writeFile(join(dir, "2026-12-28.json"), JSON.stringify(noFlags));
      assert.equal((await newestTopPackages(dir, "2026-12-31"))?.registries[0]?.percentage, null);

      const file = join(dir, "plain-file");
      await writeFile(file, "x");
      await assert.rejects(newestTopPackages(file, "2026-12-31"), /ENOTDIR/u);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  const preload = (dir: string) => `
import { readFileSync } from "node:fs";
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
globalThis.fetch = async (input) => {
  const url = String(input);
  if (url.startsWith("https://api.github.com/")) {
    return json([{ sha: "${sha40}", commit: { committer: { date: "2026-12-01T10:00:00Z" } } }]);
  }
  if (url.includes("/ConorsCode/")) return new Response(readFileSync(${JSON.stringify(join(dir, "npm.json"))}, "utf8"));
  if (url.includes("/hugovk/")) return new Response(readFileSync(${JSON.stringify(join(dir, "pypi.json"))}, "utf8"));
  if (url.startsWith("https://registry.npmjs.org/")) {
    const name = decodeURIComponent(url.slice("https://registry.npmjs.org/".length, -"/latest".length));
    return json({ name, version: "1.0.0", ...(name === "minimatch" ? { deprecated: "retired" } : {}) });
  }
  const simple = /\\/simple\\/([^/]+)\\/$/.exec(url);
  if (simple) return json({ name: simple[1], "project-status": { status: simple[1] === "boto3" ? "deprecated" : "active" } });
  const detail = /\\/pypi\\/([^/]+)\\/json$/.exec(url);
  if (detail) return json({ info: { name: detail[1], version: "9.9.9" } });
  throw new Error("unexpected request " + url);
};
`;

  test("the CLI measures both registries with injected responses and writes the snapshots", {
    timeout: 60_000,
  }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "ebb-top-main-"));
    try {
      await writeFile(join(dir, "npm.json"), await fixture("npm-top-50.json"));
      await writeFile(join(dir, "pypi.json"), await fixture("pypi-top-50.json"));
      await writeFile(join(dir, "preload.mjs"), preload(dir));
      const out = join(dir, "out");
      const run = (args: string[]) =>
        spawnSync(
          process.execPath,
          ["--import", join(dir, "preload.mjs"), resolve("dist/tools/coverage/top-packages.js"), ...args],
          { encoding: "utf8" },
        );
      const ok = run(["--checkout", sha40, "--out", out, "--limit", "2", "--date", "2026-12-06"]);
      assert.equal(ok.status, 0, ok.stderr);
      assert.match(ok.stdout, /## Coverage of flagged top packages/u);
      assert.match(ok.stdout, /npm: \d+ of 1 flagged packages covered/u);
      const written = JSON.parse(await readFile(join(out, "2026-12-06.json"), "utf8")) as TopPackageMetrics;
      assert.equal(written.checkout, sha40);
      assert.deepEqual(
        written.registries.map((row) => [row.registry, row.checked, row.flagged]),
        [
          ["npm", 2, 1],
          ["pypi", 2, 1],
        ],
      );
      const npmObservations = JSON.parse(await readFile(join(out, "npm-2026-12-06.json"), "utf8")) as {
        packages: unknown[];
      };
      assert.equal(npmObservations.packages.length, 2);

      for (const args of [
        [],
        ["--checkout", "nothex"],
        ["--checkout", sha40, "--limit", "0"],
        ["--checkout", sha40, "--date", "soon"],
      ]) {
        const bad = run(args);
        assert.equal(bad.status, 1);
        assert.match(bad.stderr, /Expected --checkout COMMIT/u);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
