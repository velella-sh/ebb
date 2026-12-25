import assert from "node:assert/strict";
import { readFile, chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { createServer } from "node:http";
import { type AddressInfo } from "node:net";
import { resolve, delimiter, join } from "node:path";
import { test, afterEach, mock, describe } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  checkSources,
  DEAD_SOURCE_LABELS,
  DEAD_SOURCE_MARKER_PREFIX,
  evaluateJsonPointer,
  extractDeadSourceHash,
  extractRuleVersionTokens,
  failingCategories,
  curlFetch,
  fetchObservation,
  formatDeadSourceMarker,
  HostRateLimiter,
  isBotChallenge,
  main,
  openDeadSourceIssues,
  renderDeadSourceIssue,
  renderSummary,
  updatedLock,
  fetchGitHubFileViaApi,
  type IssueRunner,
  type SourceLock,
  type SourceObservation,
  type SourceReport,
  defaultGitHubRunner,
  normalizeGitHubBlobUrl,
  proposeDateBumps,
  type IssueRecord,
} from "../tools/sources/check-sources.js";
import { type RegistryV2, type RegistryV2Rule } from "../src/registry.js";
import { tmpdir } from "node:os";

const NOW = new Date("2026-10-15T12:00:00Z");

function rule(id: string, urls: string[], reviewedAt = "2026-10-01"): RegistryV2Rule {
  return {
    id,
    ecosystem: "npm",
    purl: `pkg:npm/${id.split(".")[2] ?? "x"}`,
    vers: "vers:npm/*",
    event: "deprecated",
    title: "T",
    summary: "S",
    severity: "high",
    sources: urls.map((url) => ({ title: "Source", url })),
    provenance: { observedAt: "2026-09-01", reviewedAt, reviewer: "maintainer", method: "manual" },
  };
}

function registry(rules: RegistryV2Rule[], maxReviewAgeDays?: number): { name: string; registry: RegistryV2 } {
  return {
    name: "npm",
    registry: {
      schemaVersion: "ebb.registry.v2",
      ecosystem: "npm",
      ...(maxReviewAgeDays ? { freshness: { maxReviewAgeDays } } : {}),
      rules,
    },
  };
}

const page = (url: string, title: string | null = "Page", status = 200): SourceObservation => ({
  status,
  finalUrl: url,
  title,
});
const lockOf = (entries: Record<string, Omit<SourceLock["sources"][string], "checkedAt">>): SourceLock => ({
  schemaVersion: "ebb.source-lock.v1",
  sources: Object.fromEntries(
    Object.entries(entries).map(([url, entry]) => [url, { ...entry, checkedAt: "2026-10-01" }]),
  ),
});

test("reports nothing to review when every source is unchanged and every rule is fresh", async () => {
  const url = "https://example.com/a";
  const { report } = await checkSources({
    registries: [registry([rule("npm.package.a.deprecated", [url])])],
    lock: lockOf({ [url]: { finalUrl: url, title: "Page" } }),
    now: NOW,
    observe: async (u) => page(u),
  });
  assert.deepEqual(
    {
      ok: report.ok,
      stale: report.stale,
      changed: report.changed,
      unreachable: report.unreachable,
      blocked: report.blocked,
      unrecorded: report.unrecorded,
    },
    {
      ok: 1,
      stale: [],
      changed: [],
      unreachable: [],
      blocked: [],
      unrecorded: [],
    },
  );
  assert.equal(report.sources, 1);
  assert.equal(report.rules, 1);
  assert.deepEqual(failingCategories(report, ["stale", "changed", "unreachable"]), []);
});

test("reports stale rules separately from source problems", async () => {
  const url = "https://example.com/a";
  const { report } = await checkSources({
    registries: [
      registry(
        [
          rule("npm.package.old.deprecated", [url], "2025-01-01"),
          rule("npm.package.new.deprecated", [url], "2026-10-10"),
        ],
        90,
      ),
    ],
    lock: lockOf({ [url]: { finalUrl: url, title: "Page" } }),
    now: NOW,
    observe: async (u) => page(u),
  });
  assert.deepEqual(
    report.stale.map((entry) => [entry.registry, entry.ruleId, entry.maxReviewAgeDays]),
    [["npm", "npm.package.old.deprecated", 90]],
  );
  assert.equal(report.changed.length + report.unreachable.length, 0);
  assert.deepEqual(failingCategories(report, ["stale", "changed", "unreachable"]), ["stale"]);
});

test("reports moved and retitled sources as changed, with the reason", async () => {
  const moved = "https://example.com/moved";
  const retitled = "https://example.com/retitled";
  const both = "https://example.com/both";
  const { report } = await checkSources({
    registries: [registry([rule("npm.package.a.deprecated", [moved, retitled, both])])],
    lock: lockOf({
      [moved]: { finalUrl: moved, title: "Same" },
      [retitled]: { finalUrl: retitled, title: "Before" },
      [both]: { finalUrl: both, title: "Before" },
    }),
    now: NOW,
    observe: async (url) =>
      url === moved
        ? page("https://example.com/new-home", "Same")
        : url === retitled
          ? page(url, "After")
          : page("https://example.com/other", "After"),
  });
  assert.deepEqual(
    report.changed.map((entry) => [entry.url, entry.reasons]),
    [
      [both, ["final-url", "title"]],
      [moved, ["final-url"]],
      [retitled, ["title"]],
    ],
  );
  assert.equal(report.changed[0]!.recorded.title, "Before");
  assert.equal(report.changed[0]!.current.finalUrl, "https://example.com/other");
  assert.equal(report.ok, 0);
});

test("ignores differences that are not real changes", async () => {
  const url = "https://Example.com/a/#section";
  const { report } = await checkSources({
    registries: [registry([rule("npm.package.a.deprecated", [url])])],
    lock: lockOf({ [url]: { finalUrl: "https://example.com/a", title: "A   Page" } }),
    now: NOW,
    observe: async () => page("https://example.com/a/", " A Page "),
  });
  assert.equal(report.ok, 1);
  assert.equal(report.changed.length, 0);
});

test("separates unreachable, blocked, and unrecorded sources", async () => {
  const urls = [
    "https://example.com/gone",
    "https://example.com/error",
    "https://example.com/down",
    "https://example.com/challenge",
    "https://example.com/forbidden",
    "https://example.com/fresh",
  ];
  const { report } = await checkSources({
    registries: [registry([rule("npm.package.a.deprecated", urls)])],
    lock: lockOf({}),
    now: NOW,
    observe: async (url) => {
      if (url.endsWith("gone")) return page(url, "Not Found", 404);
      if (url.endsWith("error")) return page(url, "Oops", 500);
      if (url.endsWith("down")) return { status: null, finalUrl: null, title: null, error: "fetch failed" };
      if (url.endsWith("challenge")) return page(url, "Just a moment...", 403);
      if (url.endsWith("forbidden")) return page(url, "Forbidden", 403);
      return page(url);
    },
  });
  assert.deepEqual(
    report.unreachable.map((entry) => [entry.url.split("/").pop(), entry.reason]),
    [
      ["down", "fetch failed"],
      ["error", "HTTP 500"],
      ["forbidden", "HTTP 403"],
      ["gone", "HTTP 404"],
    ],
  );
  assert.deepEqual(
    report.blocked.map((entry) => entry.url.split("/").pop()),
    ["challenge"],
  );
  assert.deepEqual(
    report.unrecorded.map((entry) => entry.url.split("/").pop()),
    ["fresh"],
  );
  assert.deepEqual(failingCategories(report, ["stale", "changed", "unreachable"]), ["unreachable"]);
});

test("recognizes bot challenges by blocking status or a challenge page title", () => {
  assert.equal(isBotChallenge(page("u", "Just a moment...", 403)), true);
  assert.equal(isBotChallenge(page("u", "Attention Required! | Cloudflare", 503)), true);
  assert.equal(isBotChallenge(page("u", "403 Oracle Export Error", 403)), true);
  assert.equal(isBotChallenge(page("u", "Technical Difficulties", 403)), true);
  assert.equal(isBotChallenge(page("u", "403 Oracle Export Error", 200)), false);
  assert.equal(isBotChallenge(page("u", "Technical Difficulties", 200)), false);
  assert.equal(isBotChallenge(page("u", "Client Challenge", 200)), true);
  assert.equal(isBotChallenge(page("u", "Just a moment...", 200)), false);
  assert.equal(isBotChallenge(page("u", "Forbidden", 403)), false);
  assert.equal(isBotChallenge({ status: null, finalUrl: null, title: null }), false);
});

test("fetches each shared URL once and lists every rule that cites it", async () => {
  const shared = "https://example.com/shared";
  const calls: string[] = [];
  const { report } = await checkSources({
    registries: [
      registry([
        rule("npm.package.b.deprecated", [shared]),
        rule("npm.package.a.deprecated", [shared, "https://example.com/own"]),
      ]),
    ],
    lock: lockOf({}),
    now: NOW,
    observe: async (url) => {
      calls.push(url);
      return page(url);
    },
  });
  assert.deepEqual([...calls].sort(), ["https://example.com/own", shared]);
  assert.deepEqual(report.unrecorded.find((entry) => entry.url === shared)?.ruleIds, [
    "npm.package.a.deprecated",
    "npm.package.b.deprecated",
  ]);
  assert.equal(report.sources, 2);
});

test("produces the same report regardless of fetch completion order and honors the concurrency limit", async () => {
  const urls = Array.from({ length: 12 }, (_, index) => `https://example.com/p${index}`);
  let running = 0;
  let peak = 0;
  const run = async (delay: (index: number) => number) => {
    const { report } = await checkSources({
      registries: [registry([rule("npm.package.a.deprecated", urls)])],
      lock: lockOf({}),
      now: NOW,
      concurrency: 3,
      observe: async (url) => {
        running++;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, delay(urls.indexOf(url))));
        running--;
        return page(url);
      },
    });
    return JSON.stringify(report);
  };
  assert.equal(await run((index) => index), await run((index) => 12 - index));
  assert.ok(peak <= 3, `peak concurrency ${peak}`);
});

test("accepting an observation records reachable pages and keeps earlier entries for failures", () => {
  const ok = "https://example.com/ok";
  const down = "https://example.com/down";
  const removed = "https://example.com/removed";
  const archive = { archiveUrl: `https://web.archive.org/web/20261001130522/${ok}`, archivedAt: "2026-10-01" };
  const lock = lockOf({
    [ok]: { finalUrl: ok, title: "Old", ...archive },
    [down]: { finalUrl: down, title: "Kept" },
    [removed]: { finalUrl: removed, title: "No longer cited" },
  });
  const next = updatedLock(
    lock,
    new Map<string, SourceObservation>([
      [ok, page("https://example.com/ok-new", "New")],
      [down, { status: 500, finalUrl: down, title: "Oops" }],
    ]),
    NOW,
  );
  assert.deepEqual(next.sources, {
    [down]: lock.sources[down],
    [ok]: { finalUrl: "https://example.com/ok-new", title: "New", checkedAt: "2026-10-15", ...archive },
  });
});

test("a challenge page served with 200 never replaces the recorded title", () => {
  const url = "https://example.com/challenged";
  const lock = lockOf({ [url]: { finalUrl: url, title: "Real page" } });
  const next = updatedLock(lock, new Map<string, SourceObservation>([[url, page(url, "Client Challenge")]]), NOW);
  assert.deepEqual(next.sources, { [url]: lock.sources[url] });
});

test("renders a summary a maintainer can act on", async () => {
  const { report } = await checkSources({
    registries: [registry([rule("npm.package.a.deprecated", ["https://example.com/gone"], "2024-01-01")])],
    lock: lockOf({}),
    now: NOW,
    observe: async (url) => page(url, "Not Found", 404),
  });
  const text = renderSummary(report);
  assert.match(text, /\| Unreachable sources \| 1 \|/);
  assert.match(text, /\| Stale rules .* \| 1 \|/);
  assert.match(text, /`npm\.package\.a\.deprecated` \(npm\): reviewed 2024-01-01/);
  assert.match(text, /https:\/\/example\.com\/gone: HTTP 404; rules: `npm\.package\.a\.deprecated`/);
  assert.match(text, /Rules are never edited by this check/);
});

test("rejects unknown --fail-on categories before touching the network", async () => {
  await assert.rejects(main(["--fail-on", "everything"]), /Unknown --fail-on category "everything"/);
  await assert.rejects(main(["--out"]), /--out needs a value/);
  await assert.rejects(main(["registry"]), /Unexpected argument/);
});

test("fetchObservation follows redirects, reads the title, retries once, and reports failures", async (t) => {
  let flaky = 0;
  const server = createServer((request, response) => {
    const url = request.url ?? "/";
    if (url === "/page")
      return void response
        .writeHead(200, { "content-type": "text/html" })
        .end("<html><head><title>\n  Hello &amp;\n  World </title></head><body>x</body></html>");
    if (url === "/redirect") return void response.writeHead(302, { location: "/page" }).end();
    if (url === "/missing") return void response.writeHead(404).end("<title>Gone</title>");
    if (url === "/flaky")
      return void response
        .writeHead(++flaky === 1 ? 500 : 200, { "content-type": "text/html" })
        .end("<title>Recovered</title>");
    if (url === "/slow") return; // never answers
    if (url === "/plain") return void response.writeHead(200, { "content-type": "application/json" }).end('{"a":1}');
    response.writeHead(400).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  assert.deepEqual(await fetchObservation(`${base}/page`), {
    status: 200,
    finalUrl: `${base}/page`,
    title: "Hello &amp; World",
  });
  assert.deepEqual(await fetchObservation(`${base}/redirect`), {
    status: 200,
    finalUrl: `${base}/page`,
    title: "Hello &amp; World",
  });
  assert.deepEqual(await fetchObservation(`${base}/missing`), {
    status: 404,
    finalUrl: `${base}/missing`,
    title: "Gone",
  });
  assert.equal((await fetchObservation(`${base}/flaky`)).title, "Recovered");
  assert.equal((await fetchObservation(`${base}/plain`)).title, null);

  const slow = await fetchObservation(`${base}/slow`, 150);
  assert.equal(slow.status, null);
  assert.ok(slow.error);
  const refused = await fetchObservation("http://127.0.0.1:1/", 500);
  assert.equal(refused.status, null);
});

test("fetchObservation retries on 429 and respects Retry-After header with mock sleep", async (t) => {
  let attempts = 0;
  const sleeps: number[] = [];
  const server = createServer((_req, res) => {
    attempts++;
    if (attempts === 1) {
      res.writeHead(429, { "retry-after": "2" });
      res.end("Rate limited");
      return;
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<title>Success</title><body>Success</body>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const port = (server.address() as AddressInfo).port;
  const obs = await fetchObservation(
    `http://127.0.0.1:${port}/test`,
    5000,
    3,
    async (ms) => {
      sleeps.push(ms);
    },
    true,
  );
  assert.equal(obs.status, 200);
  assert.equal(obs.title, "Success");
  assert.equal(attempts, 2);
  assert.deepEqual(sleeps, [2000]);
});

test("fetchObservation reads web.archive.org through curl with more attempts and longer backoff", async () => {
  const url = "https://web.archive.org/web/20261031163015/https://example.com/a";
  const sleeps: number[] = [];
  let calls = 0;
  let fetched = 0;
  const fetchFn = (async () => {
    fetched++;
    return new Response("unused", { status: 200 });
  }) as typeof fetch;
  const curlFn = async (target: string) => {
    calls++;
    assert.equal(target, url);
    if (calls <= 4) return { status: 429, finalUrl: target, body: "busy" };
    return { status: 200, finalUrl: target, body: "<title>Capture</title>" };
  };
  const obs = await fetchObservation(
    url,
    5000,
    2,
    async (ms) => {
      sleeps.push(ms);
    },
    true,
    undefined,
    fetchFn,
    262_144,
    curlFn,
  );
  assert.equal(obs.status, 200);
  assert.equal(obs.title, "Capture");
  assert.equal(calls, 5);
  assert.equal(fetched, 0);
  assert.deepEqual(sleeps, [3000, 6000, 12_000, 24_000]);

  let other = 0;
  const failing = (async () => {
    other++;
    return new Response("busy", { status: 429 });
  }) as typeof fetch;
  const result = await fetchObservation("https://example.com/a", 5000, 2, async () => {}, true, undefined, failing);
  assert.equal(result.status, 429);
  assert.equal(other, 2);
});

test("detects redirects and missing version mentions in page body", async () => {
  const url = "https://example.com/node-18";
  const node18Rule: RegistryV2Rule = {
    id: "nodejs.runtime.eol-18",
    ecosystem: "nodejs",
    purl: "pkg:generic/nodejs",
    vers: "vers:npm/>=18.0.0|<19.0.0",
    event: "end-of-life",
    title: "Node 18 EOL",
    summary: "Node 18 is EOL",
    severity: "high",
    sources: [{ title: "Node 18 notice", url }],
    provenance: { observedAt: "2026-09-01", reviewedAt: "2026-09-01", reviewer: "maintainer", method: "manual" },
  };

  const tokens = extractRuleVersionTokens(node18Rule);
  assert.ok(tokens.includes("18.0.0"));
  assert.ok(tokens.includes("18"));

  // 1. Page with different finalUrl (redirected)
  const { report: rep1 } = await checkSources({
    registries: [
      { name: "nodejs", registry: { schemaVersion: "ebb.registry.v2", ecosystem: "nodejs", rules: [node18Rule] } },
    ],
    lock: lockOf({ [url]: { finalUrl: url, title: "Node 18" } }),
    now: NOW,
    observe: async () => ({
      status: 200,
      finalUrl: "https://example.com/home",
      title: "Node 18",
      contentSnippet: "Mentions Node 18 here",
    }),
  });
  assert.equal(rep1.changed.length, 1);
  assert.ok(rep1.changed[0]!.reasons.includes("final-url"));

  // 2. Page that dropped version 18 mention
  const { report: rep2 } = await checkSources({
    registries: [
      { name: "nodejs", registry: { schemaVersion: "ebb.registry.v2", ecosystem: "nodejs", rules: [node18Rule] } },
    ],
    lock: lockOf({ [url]: { finalUrl: url, title: "Generic Releases" } }),
    now: NOW,
    observe: async () => ({
      status: 200,
      finalUrl: url,
      title: "Generic Releases",
      contentSnippet: "We only talk about Node 22 and 24 here now.",
    }),
  });
  assert.equal(rep2.changed.length, 1);
  assert.ok(rep2.changed[0]!.reasons.includes("version-missing"));
});

test("stores health status (ok, changed) in updatedLock", () => {
  const urlOk = "https://example.com/ok";
  const urlChanged = "https://example.com/changed";
  const lock: SourceLock = {
    schemaVersion: "ebb.source-lock.v1",
    sources: {
      [urlOk]: { finalUrl: urlOk, title: "OK", checkedAt: "2026-10-01", status: "ok" },
      [urlChanged]: { finalUrl: urlChanged, title: "Old Title", checkedAt: "2026-10-01", status: "ok" },
    },
  };

  const obs = new Map<string, SourceObservation>([
    [urlOk, { status: 200, finalUrl: urlOk, title: "OK" }],
    [urlChanged, { status: 200, finalUrl: urlChanged, title: "New Title" }],
  ]);

  const report = {
    schemaVersion: "ebb.source-check.v1" as const,
    checkedAt: "2026-10-15T00:00:00Z",
    registries: 1,
    rules: 2,
    sources: 2,
    ok: 1,
    stale: [],
    duePromotion: [],
    unreachable: [],
    changed: [
      {
        url: urlChanged,
        reasons: ["title" as const],
        recorded: lock.sources[urlChanged]!,
        current: { finalUrl: urlChanged, title: "New Title" },
        ruleIds: ["rule.1"],
      },
    ],
    blocked: [],
    unrecorded: [],
  };

  const next = updatedLock(lock, obs, NOW, report);
  assert.equal(next.sources[urlOk]?.status, "ok");
  assert.equal(next.sources[urlChanged]?.status, "changed");
});

test("dead source issue generator and deduplication", async () => {
  const deadUrl = "https://example.com/dead";
  const entry = { url: deadUrl, reason: "HTTP 404", ruleIds: ["npm.package.foo.deprecated"] };
  const issue = renderDeadSourceIssue(entry);

  assert.ok(issue.title.includes("npm.package.foo.deprecated"));
  assert.ok(issue.body.includes(DEAD_SOURCE_MARKER_PREFIX));
  assert.ok(issue.body.split("\n").includes(`- **Source URL**: \`${deadUrl}\``));
  assert.deepEqual(issue.labels, DEAD_SOURCE_LABELS);

  const hash = extractDeadSourceHash(issue.body);
  assert.ok(hash);
  assert.equal(hash, extractDeadSourceHash(formatDeadSourceMarker(deadUrl)));

  // Test issue runner with deduplication
  const created: { title: string; body: string; labels: string[] }[] = [];
  const mockRunner: IssueRunner = {
    async listExisting() {
      return [{ title: "Existing", body: issue.body, state: "OPEN" }];
    },
    async createIssue(iss) {
      created.push(iss);
      return 1;
    },
  };

  const report = {
    schemaVersion: "ebb.source-check.v1" as const,
    checkedAt: "2026-10-15T00:00:00Z",
    registries: 1,
    rules: 1,
    sources: 1,
    ok: 0,
    stale: [],
    duePromotion: [],
    unreachable: [entry],
    changed: [],
    blocked: [],
    unrecorded: [],
  };

  // Should skip because already tracked in existing
  const res1 = await openDeadSourceIssues(report, mockRunner, { maxOpen: 5 });
  assert.equal(res1.opened.length, 0);
  assert.equal(res1.skipped.length, 1);
  assert.equal(created.length, 0);

  // When not existing, it should create
  const emptyRunner: IssueRunner = {
    async listExisting() {
      return [];
    },
    async createIssue(iss) {
      created.push(iss);
      return 42;
    },
  };
  const res2 = await openDeadSourceIssues(report, emptyRunner, { maxOpen: 5 });
  assert.equal(res2.opened.length, 1);
  assert.equal(created.length, 1);
  assert.equal(res2.opened[0]?.url, deadUrl);
});

test("source check report conforms to schemas/source-report.v1.schema.json", async () => {
  const url = "https://example.com/ok";
  const { report } = await checkSources({
    registries: [registry([rule("npm.package.a.deprecated", [url])])],
    lock: lockOf({ [url]: { finalUrl: url, title: "Page" } }),
    now: NOW,
    observe: async (u) => page(u),
  });

  const schemaPath = resolve("schemas/source-report.v1.schema.json");
  const schema = JSON.parse(await readFile(schemaPath, "utf8")) as object;
  const ajv = new Ajv2020({ allErrors: true });
  const validate = ajv.compile(schema);
  const valid = validate(report);
  assert.equal(valid, true, `Validation failed: ${JSON.stringify(validate.errors)}`);
});

test("JSON pointer structured source checks: match, changed value, and unresolved pointer", async () => {
  const jsonUrl = "https://example.com/schedule.json";
  const ruleMatch: RegistryV2Rule = {
    ...rule("npm.pkg.match.deprecated", [jsonUrl]),
    deadline: "2026-04-30",
    sources: [{ title: "Schedule", url: jsonUrl, accessedAt: "2026-10-01", pointer: "/v20/end" }],
  };
  const ruleTimestamp: RegistryV2Rule = {
    ...ruleMatch,
    id: "npm.pkg.timestamp.deprecated",
    sources: [{ title: "Schedule", url: jsonUrl, accessedAt: "2026-10-01", pointer: "/v21/end" }],
  };
  const ruleChanged: RegistryV2Rule = {
    ...rule("npm.pkg.changed.deprecated", [jsonUrl]),
    deadline: "2026-04-30",
    sources: [{ title: "Schedule", url: jsonUrl, accessedAt: "2026-10-01", pointer: "/v18/end" }],
  };
  const ruleUnresolved: RegistryV2Rule = {
    ...rule("npm.pkg.unresolved.deprecated", [jsonUrl]),
    deadline: "2026-04-30",
    sources: [{ title: "Schedule", url: jsonUrl, accessedAt: "2026-10-01", pointer: "/missing/key" }],
  };

  const scheduleDoc = {
    v20: { end: "2026-04-30" },
    v21: { end: "2026-04-30T21:15:00.123Z" },
    v18: { end: "2025-04-30" }, // differs from 2026-04-30
  };

  // 1. Evaluate pointer helper directly
  assert.equal(evaluateJsonPointer(scheduleDoc, "/v20/end"), "2026-04-30");
  assert.equal(evaluateJsonPointer(scheduleDoc, "/v18/end"), "2025-04-30");
  assert.equal(evaluateJsonPointer(scheduleDoc, "/missing/key"), undefined);

  // 2. checkSources integration
  const { report } = await checkSources({
    registries: [
      {
        name: "npm",
        registry: {
          schemaVersion: "ebb.registry.v2",
          ecosystem: "npm",
          rules: [ruleMatch, ruleTimestamp, ruleChanged, ruleUnresolved],
        },
      },
    ],
    lock: lockOf({ [jsonUrl]: { finalUrl: jsonUrl, title: null } }),
    now: NOW,
    observe: async () => ({
      status: 200,
      finalUrl: jsonUrl,
      title: null,
      contentSnippet: JSON.stringify(scheduleDoc),
    }),
  });

  assert.ok(report.matchedDates?.some(({ ruleId }) => ruleId === ruleTimestamp.id));

  const changed = report["date-changed"] ?? [];
  assert.equal(changed.length, 2);

  // Changed value finding
  const changedFinding = changed.find((c) => c.ruleIds.includes("npm.pkg.changed.deprecated"));
  assert.ok(changedFinding);
  assert.equal(changedFinding.expected, "2026-04-30");
  assert.equal(changedFinding.actual, "2025-04-30");

  // Unresolved pointer finding
  const unresolvedFinding = changed.find((c) => c.ruleIds.includes("npm.pkg.unresolved.deprecated"));
  assert.ok(unresolvedFinding);
  assert.equal(unresolvedFinding.expected, "2026-04-30");
  assert.equal(unresolvedFinding.actual, null);
});

test("dead source fallback with and without archived copy", async () => {
  const deadWithArchive = "https://example.com/dead-with-archive";
  const deadWithoutArchive = "https://example.com/dead-without-archive";
  const archiveSnapshotUrl = "https://web.archive.org/web/20261001000000/https://example.com/dead-with-archive";

  const ruleWithArchive: RegistryV2Rule = {
    ...rule("npm.pkg.archived.deprecated", [deadWithArchive]),
    deadline: "2026-04-30",
    sources: [
      {
        title: "Dead source",
        url: deadWithArchive,
        accessedAt: "2026-10-01",
        archiveUrl: archiveSnapshotUrl,
        archivedAt: "2026-10-01",
      },
    ],
  };

  const ruleWithoutArchive: RegistryV2Rule = {
    ...rule("npm.pkg.no-archive.deprecated", [deadWithoutArchive]),
    deadline: "2026-04-30",
    sources: [
      {
        title: "Dead source without archive",
        url: deadWithoutArchive,
        accessedAt: "2026-10-01",
      },
    ],
  };

  const { report } = await checkSources({
    registries: [
      {
        name: "npm",
        registry: {
          schemaVersion: "ebb.registry.v2",
          ecosystem: "npm",
          rules: [ruleWithArchive, ruleWithoutArchive],
        },
      },
    ],
    lock: lockOf({
      [deadWithArchive]: { finalUrl: deadWithArchive, title: "Dead" },
      [deadWithoutArchive]: { finalUrl: deadWithoutArchive, title: "Dead" },
    }),
    now: NOW,
    observe: async (url) => {
      if (url === deadWithArchive || url === deadWithoutArchive) {
        return { status: 404, finalUrl: url, title: "Not Found", error: "HTTP 404" };
      }
      if (url === archiveSnapshotUrl) {
        return {
          status: 200,
          finalUrl: archiveSnapshotUrl,
          title: "Archived Snapshot",
          contentSnippet: "Snapshot preserved from April 30, 2026.",
        };
      }
      return page(url);
    },
  });

  // With archive -> reported in archived-only, not in unreachable
  const archived = report["archived-only"] ?? [];
  assert.equal(archived.length, 1);
  assert.equal(archived[0]?.url, deadWithArchive);
  assert.equal(archived[0]?.archiveUrl, archiveSnapshotUrl);

  // Without archive -> reported in unreachable
  assert.equal(report.unreachable.length, 1);
  assert.equal(report.unreachable[0]?.url, deadWithoutArchive);
});

test("per-host concurrency limiter limits concurrent requests to two per host", async () => {
  const limiter = new HostRateLimiter(2);
  let activeHost1 = 0;
  let peakHost1 = 0;

  const runRequest = async (url: string) => {
    const release = await limiter.acquire(url);
    try {
      activeHost1++;
      peakHost1 = Math.max(peakHost1, activeHost1);
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      activeHost1--;
      release();
    }
  };

  const urls = Array.from({ length: 6 }, (_, i) => `https://example.com/page${i}`);
  await Promise.all(urls.map(runRequest));

  assert.ok(peakHost1 <= 2, `Peak host concurrency was ${peakHost1}, expected <= 2`);
});

test("openDeadSourceIssues does not open issue on single failure", async () => {
  const url = "https://example.com/single-fail";
  const now = new Date("2026-11-27T10:00:00Z");
  const report: SourceReport = {
    schemaVersion: "ebb.source-check.v1",
    checkedAt: now.toISOString(),
    registries: 1,
    rules: 1,
    sources: 1,
    ok: 0,
    stale: [],
    duePromotion: [],
    unreachable: [{ url, reason: "HTTP 500", ruleIds: ["test.rule"] }],
    changed: [],
    blocked: [],
    unrecorded: [],
  };

  const lock: SourceLock = {
    schemaVersion: "ebb.source-lock.v1",
    sources: {
      [url]: {
        finalUrl: url,
        title: "Test",
        checkedAt: "2026-11-20",
        status: "ok",
      },
    },
  };

  let opened = 0;
  const mockRunner: IssueRunner = {
    async listExisting() {
      return [];
    },
    async createIssue() {
      opened++;
      return 1;
    },
  };

  const res1 = await openDeadSourceIssues(report, mockRunner, { lock, now, dryRun: true });
  assert.equal(res1.opened.length, 0);
  assert.equal(res1.skipped.length, 1);
  assert.ok(lock.sources[url]!.firstFailedAt);

  // Second failure less than 24 hours later (e.g. 12 hours later) -> still no issue
  const twelveHoursLater = new Date("2026-11-27T22:00:00Z");
  const res2 = await openDeadSourceIssues(report, mockRunner, { lock, now: twelveHoursLater, dryRun: true });
  assert.equal(res2.opened.length, 0);
  assert.equal(res2.skipped.length, 1);

  // Third failure 25 hours later -> opens issue!
  const twentyFiveHoursLater = new Date("2026-11-28T11:00:00Z");
  const res3 = await openDeadSourceIssues(report, mockRunner, { lock, now: twentyFiveHoursLater, dryRun: true });
  assert.equal(res3.opened.length, 1);
});

test("fetchObservation handles GitHub blob URLs via API", async () => {
  const githubBlobUrl = "https://github.com/actions/checkout/blob/v4/action.yml";
  const mockFetch: typeof fetch = async (input: RequestInfo | URL) => {
    const urlStr = String(input);
    if (urlStr.includes("api.github.com/repos/actions/checkout/contents/action.yml")) {
      const content = Buffer.from("name: Checkout\ndescription: Action for git checkout\n").toString("base64");
      return new Response(JSON.stringify({ encoding: "base64", content }), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  };

  const obs = await fetchGitHubFileViaApi(githubBlobUrl, undefined, mockFetch);
  assert.ok(obs);
  assert.equal(obs.status, 200);
  assert.equal(obs.title, "actions/checkout: action.yml");
  assert.match(obs.contentSnippet ?? "", /name: Checkout/);
});

test("curlFetch returns the status, final URL and a bounded body from a local server", async () => {
  let agent = "";
  const server = createServer((request, response) => {
    agent = String(request.headers["user-agent"]);
    if (request.url === "/moved") {
      response.writeHead(302, { location: "/final" });
      response.end();
      return;
    }
    if (request.url === "/gzip") {
      response.writeHead(200, { "content-encoding": "gzip" });
      response.end(gzipSync("<title>Compressed</title>"));
      return;
    }
    response.writeHead(request.url === "/busy" ? 429 : 200, { "content-type": "text/html" });
    response.end("<title>Local</title>0123456789");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  try {
    const base = `http://127.0.0.1:${port}`;
    const moved = await curlFetch(`${base}/moved`, 5000, 262_144);
    assert.equal(moved.status, 200);
    assert.equal(moved.finalUrl, `${base}/final`);
    assert.match(agent, /^ebb-source-check /);
    assert.equal((await curlFetch(`${base}/busy`, 5000, 262_144)).status, 429);
    assert.equal((await curlFetch(`${base}/x`, 5000, 12)).body, "<title>Local");
    assert.equal((await curlFetch(`${base}/gzip`, 5000, 262_144)).body, "<title>Compressed</title>");
    await assert.rejects(curlFetch("http://127.0.0.1:1/", 2000, 100));
  } finally {
    server.close();
  }
});

describe("check sources scenarios", () => {
  afterEach(() => mock.restoreAll());

  const now = new Date("2026-12-07T12:00:00Z");
  const base = "https://example.com";

  function makeRule(id: string, url: string, extra: Record<string, unknown> = {}, source: object = {}): RegistryV2Rule {
    return {
      id,
      ecosystem: "npm",
      purl: `pkg:npm/${id}`,
      vers: "vers:npm/<12.1.0",
      event: "deprecated",
      title: "Title",
      summary: "Summary",
      severity: "medium",
      sources: [{ title: "Source", url, accessedAt: "2026-12-01", ...source }],
      provenance: { observedAt: "2026-12-01", reviewedAt: "2026-12-01", reviewer: "test", method: "manual" },
      ...extra,
    } as RegistryV2Rule;
  }

  const registryOf = (rules: RegistryV2Rule[]): RegistryV2 =>
    ({ schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules }) as RegistryV2;

  const ok = (title: string, snippet?: string, extra: Partial<SourceObservation> = {}): SourceObservation => ({
    status: 200,
    finalUrl: "https://example.com/final",
    title,
    ...(snippet === undefined ? {} : { contentSnippet: snippet }),
    ...extra,
  });

  test("isBotChallenge recognises challenge titles only on blocking statuses", () => {
    assert.equal(isBotChallenge({ status: null, finalUrl: null, title: "Just a moment" }), false);
    assert.equal(isBotChallenge({ status: 200, finalUrl: "x", title: "Client Challenge" }), true);
    assert.equal(isBotChallenge({ status: 403, finalUrl: "x", title: "Just a moment..." }), true);
    assert.equal(isBotChallenge({ status: 200, finalUrl: "x", title: "Just a moment" }), false);
    assert.equal(isBotChallenge({ status: 503, finalUrl: "x", title: null }), false);
  });

  test("evaluateJsonPointer walks objects and arrays and rejects bad pointers", () => {
    const doc = { a: { "b/c": [10, { d: "x" }], "~k": 1 }, n: null };
    assert.equal(evaluateJsonPointer(doc, "/a/b~1c/0"), 10);
    assert.equal(evaluateJsonPointer(doc, "/a/b~1c/1/d"), "x");
    assert.equal(evaluateJsonPointer(doc, "/a/~0k"), 1);
    assert.equal(evaluateJsonPointer(doc, "/a/b~1c/9"), undefined);
    assert.equal(evaluateJsonPointer(doc, "/a/b~1c/-1"), undefined);
    assert.equal(evaluateJsonPointer(doc, "/a/b~1c/x"), undefined);
    assert.equal(evaluateJsonPointer(doc, "/missing"), undefined);
    assert.equal(evaluateJsonPointer(doc, "/n/x"), undefined);
    assert.equal(evaluateJsonPointer(doc, "/a/b~1c/0/z"), undefined);
    assert.throws(() => evaluateJsonPointer(doc, "a"), /must start with/);
  });

  test("HostRateLimiter queues requests and reopens slots after the queue drains", { timeout: 1_000 }, async () => {
    const limiter = new HostRateLimiter(1);
    assert.equal(limiter.maxPerHost, 1);
    const first = await limiter.acquire(`${base}/a`);
    let secondGranted = false;
    const second = limiter.acquire(`${base}/b`).then((release) => {
      secondGranted = true;
      return release;
    });
    const third = limiter.acquire("not a url");
    const fourth = limiter.acquire("also not a url").then((release) => release);
    await Promise.resolve();
    assert.equal(secondGranted, false);
    first();
    (await second)();
    (await third)();
    (await fourth)();
    (await limiter.acquire(`${base}/after-queue`))();
    (await limiter.acquire("not a url"))();
    const wide = new HostRateLimiter(2);
    const [one, two] = await Promise.all([wide.acquire(`${base}/1`), wide.acquire(`${base}/2`)]);
    one();
    two();
  });

  test("checkSources classifies every kind of source outcome", async () => {
    const url = (name: string) => `${base}/${name}`;
    const rules = [
      makeRule("blocked", url("blocked")),
      makeRule(
        "archived-pointer",
        url("dead-pointer"),
        { deadline: "2027-01-01" },
        { pointer: "/eol", archiveUrl: url("arc-pointer") },
      ),
      makeRule("archived-text", url("dead-text"), { deadline: "2027-02-02" }, { archiveUrl: url("arc-text") }),
      makeRule(
        "archived-badjson",
        url("dead-badjson"),
        { deadline: "2027-03-03" },
        { pointer: "/eol", archiveUrl: url("arc-bad") },
      ),
      makeRule(
        "archived-match",
        url("dead-match"),
        { deadline: "2027-04-04" },
        { pointer: "/eol", archiveUrl: url("arc-match") },
      ),
      makeRule("dead", url("dead")),
      makeRule("dead-lockarchive", url("dead-lock")),
      makeRule("unrecorded", url("unrecorded")),
      makeRule("changed", url("changed")),
      makeRule("json-ok", url("json-ok"), { deadline: "2027-10-31" }, { pointer: "/eol" }),
      makeRule("json-bad", url("json-bad"), { deadline: "2027-10-31" }, { pointer: "/eol" }),
      makeRule("json-missing", url("json-missing"), { deadline: "2027-10-31" }, { pointer: "/nothing" }),
      makeRule("text-missing", url("text-missing"), { deadline: "2027-05-05" }),
      makeRule("text-ok", url("text-ok"), { deadline: "2027-06-06" }),
      makeRule("plain", url("plain")),
      makeRule("due", url("plain"), { event: "scheduled-end-of-life", deadline: "2026-01-01" }),
    ];
    const lock: SourceLock = {
      schemaVersion: "ebb.source-lock.v1",
      sources: {
        [url("dead-lock")]: {
          finalUrl: url("dead-lock"),
          title: "t",
          checkedAt: "2026-01-01",
          archiveUrl: url("arc-gone"),
        },
        [url("changed")]: { finalUrl: url("old"), title: "Old", checkedAt: "2026-01-01", contentHash: "stale" },
        [url("json-ok")]: { finalUrl: url("json-ok"), title: "J", checkedAt: "2026-01-01" },
        [url("json-bad")]: { finalUrl: url("json-bad"), title: "J", checkedAt: "2026-01-01" },
        [url("json-missing")]: { finalUrl: url("json-missing"), title: "J", checkedAt: "2026-01-01" },
        [url("text-missing")]: { finalUrl: url("text-missing"), title: "T", checkedAt: "2026-01-01" },
        [url("text-ok")]: { finalUrl: url("text-ok"), title: "T", checkedAt: "2026-01-01" },
        [url("plain")]: { finalUrl: url("plain"), title: "P", checkedAt: "2026-01-01" },
      },
    };
    const observations: Record<string, SourceObservation> = {
      [url("blocked")]: { status: 403, finalUrl: url("blocked"), title: "Just a moment" },
      [url("dead-pointer")]: { status: 404, finalUrl: null, title: null },
      [url("dead-text")]: { status: null, finalUrl: null, title: null, error: "timeout" },
      [url("dead-badjson")]: { status: 410, finalUrl: null, title: null },
      [url("dead-match")]: { status: 410, finalUrl: null, title: null },
      [url("arc-pointer")]: ok("A", '{"eol":"2030"}'),
      [url("arc-text")]: ok("A", "nothing useful"),
      [url("arc-bad")]: ok("A", "not json"),
      [url("arc-match")]: ok("A", '{"eol":"2027-04-04"}'),
      [url("dead")]: { status: 500, finalUrl: null, title: null },
      [url("dead-lock")]: { status: 404, finalUrl: null, title: null },
      [url("arc-gone")]: { status: 404, finalUrl: null, title: null },
      [url("unrecorded")]: ok("U", undefined, { finalUrl: url("unrecorded") }),
      [url("changed")]: ok("New title", "Release notes for 9.0 only", {
        finalUrl: url("new"),
        redirected: true,
      }),
      [url("json-ok")]: ok("J", '{"eol":"2027-10"}', { finalUrl: url("json-ok") }),
      [url("json-bad")]: ok("J", '{"eol":"2020-01-01"}', { finalUrl: url("json-bad") }),
      [url("json-missing")]: ok("J", '{"eol":"2027-10-31"}', { finalUrl: url("json-missing") }),
      [url("text-missing")]: ok("T", "no date here", { finalUrl: url("text-missing") }),
      [url("text-ok")]: ok("T", "Version 12.1.0 ends 2027-06-06.", { finalUrl: url("text-ok") }),
      [url("plain")]: ok("P", "Version 12.1.0 notes", { finalUrl: url("plain") }),
    };
    const { report } = await checkSources({
      registries: [{ name: "npm", registry: registryOf(rules) }],
      lock,
      now,
      // Two workers never exceed the per-host limit, so the limiter's hand-off path stays out of this test.
      concurrency: 2,
      observe: async (target) =>
        observations[target] ?? { status: null, finalUrl: null, title: null, error: "unexpected" },
    });
    assert.deepEqual(
      report.blocked.map((entry) => entry.url),
      [url("blocked")],
    );
    assert.deepEqual(report["archived-only"]!.map((entry) => entry.url).sort(), [
      url("dead-badjson"),
      url("dead-match"),
      url("dead-pointer"),
      url("dead-text"),
    ]);
    assert.deepEqual(report.unreachable.map((entry) => entry.url).sort(), [url("dead"), url("dead-lock")]);
    assert.deepEqual(
      report.unrecorded.map((entry) => entry.url),
      [url("unrecorded")],
    );
    const changed = report.changed.find((entry) => entry.url === url("changed"))!;
    assert.deepEqual(changed.reasons, ["final-url", "title", "version-missing"]);
    assert.equal(report["content-changed"]!.length, 1);
    assert.equal(report.duePromotion.length, 1);
    const dateChanged = report["date-changed"]!.map((entry) => entry.ruleIds[0]).sort();
    assert.deepEqual(dateChanged, ["archived-badjson", "archived-pointer", "json-bad", "json-missing"]);
    assert.deepEqual(report["date-missing"]!.map((entry) => entry.ruleIds[0]).sort(), [
      "archived-text",
      "due",
      "text-missing",
    ]);
    assert.ok(report.matchedDates!.length >= 2);
    assert.ok(report.ok >= 1);
    assert.match(renderSummary(report), /Source freshness/);
  });

  test("updatedLock records reachable pages, keeps failures and tracks report outcomes", () => {
    const lock: SourceLock = {
      schemaVersion: "ebb.source-lock.v1",
      sources: {
        [`${base}/kept`]: { finalUrl: `${base}/kept`, title: "old", checkedAt: "2026-01-01" },
        [`${base}/page`]: {
          finalUrl: `${base}/page`,
          title: "old",
          checkedAt: "2026-01-01",
          status: "ok",
          archiveUrl: "https://web.archive.org/x",
          archivedAt: "2026-01-01",
          contentHash: "prior",
        },
      },
    };
    const observations = new Map<string, SourceObservation>([
      [`${base}/kept`, { status: 500, finalUrl: null, title: null }],
      [`${base}/page`, ok("New", undefined, { finalUrl: `${base}/page` })],
      [`${base}/fresh`, ok("Fresh", "body text", { finalUrl: `${base}/fresh` })],
      [`${base}/challenge`, { status: 403, finalUrl: `${base}/challenge`, title: "Just a moment" }],
      [`${base}/changed`, ok("C", undefined, { finalUrl: `${base}/changed` })],
      [`${base}/dchanged`, ok("D", undefined, { finalUrl: `${base}/dchanged` })],
      [`${base}/dmissing`, ok("M", undefined, { finalUrl: `${base}/dmissing` })],
    ]);
    const plain = updatedLock(lock, observations, now);
    assert.equal(plain.sources[`${base}/kept`], lock.sources[`${base}/kept`]);
    assert.equal(plain.sources[`${base}/page`]!.status, "ok");
    assert.equal(plain.sources[`${base}/page`]!.archivedAt, "2026-01-01");
    assert.equal(plain.sources[`${base}/page`]!.contentHash, "prior");
    assert.equal(plain.sources[`${base}/fresh`]!.status, undefined);
    assert.ok(plain.sources[`${base}/fresh`]!.contentHash);
    assert.equal(plain.sources[`${base}/challenge`], undefined);
    assert.equal(plain.sources[`${base}/page`]!.checkedAt, "2026-12-07");

    const report = {
      changed: [{ url: `${base}/changed` }],
      "date-changed": [{ url: `${base}/dchanged` }],
      "date-missing": [{ url: `${base}/dmissing` }],
    } as unknown as SourceReport;
    const withReport = updatedLock(lock, observations, now, report);
    assert.equal(withReport.sources[`${base}/changed`]!.status, "changed");
    assert.equal(withReport.sources[`${base}/dchanged`]!.status, "date-changed");
    assert.equal(withReport.sources[`${base}/dmissing`]!.status, "date-missing");
    assert.equal(withReport.sources[`${base}/page`]!.status, "ok");
  });

  test("GitHub blob URLs are read through the contents API", async () => {
    assert.equal(normalizeGitHubBlobUrl(`${base}/x`), null);
    assert.deepEqual(normalizeGitHubBlobUrl("https://github.com/o/r/blob/main/docs/a.md"), {
      owner: "o",
      repo: "r",
      ref: "main",
      path: "docs/a.md",
    });
    const blob = "https://github.com/o/r/blob/main/docs/a.md";
    assert.equal(await fetchGitHubFileViaApi(`${base}/x`), null);

    const seen: RequestInit[] = [];
    const respond = (response: () => Response) => async (_url: string | URL | Request, init?: RequestInit) => {
      seen.push(init ?? {});
      return response();
    };
    const content = Buffer.from("hello world").toString("base64");
    const good = await fetchGitHubFileViaApi(
      blob,
      "tok",
      respond(() =>
        Response.json({ encoding: "base64", content: `${content.slice(0, 4)}\n${content.slice(4)}`, name: "a.md" }),
      ) as typeof fetch,
    );
    assert.equal(good?.contentSnippet, "hello world");
    assert.equal(good?.title, "o/r: a.md");
    assert.equal((seen[0]!.headers as Record<string, string>).authorization, "Bearer tok");

    const bare = await fetchGitHubFileViaApi(blob, "tok", respond(() => Response.json({})) as typeof fetch);
    assert.equal(bare?.contentSnippet, "");
    assert.equal(bare?.title, "o/r: docs/a.md");

    for (const [status, pattern] of [
      [404, /not found/],
      [403, /rate limited \(403\)/],
      [429, /rate limited \(429\)/],
      [500, /API error 500/],
    ] as const) {
      const result = await fetchGitHubFileViaApi(
        blob,
        "t",
        respond(() => new Response("", { status })) as typeof fetch,
      );
      assert.equal(result?.status, status);
      assert.match(result!.error!, pattern);
    }
    const failed = await fetchGitHubFileViaApi(blob, "t", (async () => {
      throw new Error("offline");
    }) as typeof fetch);
    assert.deepEqual(failed, { status: null, finalUrl: blob, title: null, error: "offline" });
  });

  function stubFetch(handler: (url: string, index: number) => Response | Promise<Response>) {
    const calls: string[] = [];
    mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
      calls.push(String(input));
      return handler(String(input), calls.length - 1);
    });
    return calls;
  }

  test("fetchObservation reads titles, snippets and retries transient failures", async () => {
    stubFetch(() => new Response("<html><title> Hello \n World </title><body>rest</body>"));
    const title = await fetchObservation(`${base}/a`);
    assert.equal(title.title, "Hello World");
    assert.equal(title.contentSnippet, undefined);

    mock.restoreAll();
    stubFetch(() => {
      const response = new Response("<title>T</title>body", { status: 200 });
      Object.defineProperty(response, "url", { value: `${base}/b` });
      return response;
    });
    const snippet = await fetchObservation(`${base}/a`, 1000, 2, undefined, true);
    assert.equal(snippet.redirected, true);
    assert.equal(snippet.finalUrl, `${base}/b`);
    assert.match(snippet.contentSnippet!, /body/);

    mock.restoreAll();
    const sleeps: number[] = [];
    const sleep = async (ms: number) => void sleeps.push(ms);
    let calls = stubFetch((_url, index) =>
      index === 0
        ? new Response("", { status: 429, headers: { "retry-after": "3" } })
        : new Response("<title>ok</title>"),
    );
    assert.equal((await fetchObservation(`${base}/r`, 1000, 3, sleep)).status, 200);
    assert.deepEqual(sleeps, [3000]);
    assert.equal(calls.length, 2);

    mock.restoreAll();
    sleeps.length = 0;
    calls = stubFetch((_url, index) =>
      index === 0
        ? new Response("", { status: 503, headers: { "retry-after": "junk" } })
        : new Response("", { status: 503 }),
    );
    assert.equal((await fetchObservation(`${base}/r`, 1000, 2, sleep)).status, 503);
    assert.deepEqual(sleeps, [500]);

    mock.restoreAll();
    sleeps.length = 0;
    calls = stubFetch(() => {
      throw new Error("connection reset");
    });
    const failed = await fetchObservation(`${base}/r`, 1000, 3, sleep);
    assert.equal(failed.status, null);
    assert.match(failed.error!, /connection reset/);
    assert.deepEqual(sleeps, [500, 1000]);
    assert.equal(calls.length, 3);
    assert.equal((await fetchObservation(`${base}/r`, 1000, 0, sleep)).error, "not attempted");

    mock.restoreAll();
    const viaGithub = await fetchObservation(
      "https://github.com/o/r/blob/main/a.md",
      1000,
      2,
      sleep,
      false,
      "t",
      (async () => Response.json({ encoding: "base64", content: Buffer.from("x").toString("base64") })) as typeof fetch,
    );
    assert.equal(viaGithub.status, 200);
  });

  test("a completed observation does not wait for transport cancellation", { timeout: 1_000 }, async () => {
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("<title>Source evidence</title>"));
        },
        cancel() {
          return new Promise(() => {});
        },
      }),
    );
    const observe: typeof fetch = async () => response;
    const result = await fetchObservation(`${base}/slow-cleanup`, 100, 1, undefined, false, undefined, observe);
    assert.equal(result.title, "Source evidence");
    assert.equal(result.status, 200);
  });

  test("source deadlines settle stalled headers and bodies", { timeout: 1_000 }, async () => {
    const stalledHeaders: typeof fetch = async () => new Promise(() => {});
    const stalledBody: typeof fetch = async () => new Response(new ReadableStream());
    for (const fetchFn of [stalledHeaders, stalledBody]) {
      for (const url of [`${base}/stall`, "https://github.com/o/r/blob/main/a.json"]) {
        const result = await fetchObservation(url, 20, 1, undefined, true, undefined, fetchFn);
        assert.equal(result.status, null);
        assert.match(result.error ?? "", /timed out after 20 ms/);
      }
    }
  });

  function fakeRunner(existing: IssueRecord[], withMutators = true) {
    const log: string[] = [];
    const runner: IssueRunner = {
      listExisting: async () => existing,
      createIssue: async (issue) => (log.push(`create ${issue.title}`), 1),
      ...(withMutators
        ? {
            updateIssue: async (number: number) => void log.push(`update ${number}`),
            closeIssue: async (number: number) => void log.push(`close ${number}`),
          }
        : {}),
    };
    return { runner, log };
  }

  const report = (urls: string[]) =>
    ({
      unreachable: urls.map((url) => ({ url, reason: "HTTP 404", ruleIds: ["r1", "r2"] })),
    }) as unknown as SourceReport;

  test("openDeadSourceIssues opens, updates, closes and throttles issues", async () => {
    const marker = (url: string) => {
      const { body } = renderIssue(url);
      return body;
    };
    function renderIssue(url: string) {
      return { body: `<!-- ebb-dead-source: ${hash(url)} -->` };
    }
    const { createHash } = await import("node:crypto");
    const hash = (url: string) => createHash("sha256").update(url).digest("hex").slice(0, 16);

    const gone = `${base}/gone`;
    const still = `${base}/still`;
    const fresh = `${base}/fresh`;
    const second = `${base}/second`;
    const existing: IssueRecord[] = [
      { number: 1, title: "t", body: marker(gone), state: "OPEN" },
      { number: 2, title: "t", body: marker(still) },
      { number: 3, title: "closed", body: marker(`${base}/closed`), state: "CLOSED" },
      { number: 4, title: "other", body: "unrelated" },
    ];
    const { runner, log } = fakeRunner(existing);
    const result = await openDeadSourceIssues(report([still, fresh, second]), runner, { maxOpen: 3, now });
    assert.deepEqual(result.closed, [1]);
    assert.equal(result.updated.length, 1);
    assert.equal(result.opened.length, 2);
    assert.deepEqual(log, [
      "close 1",
      "update 2",
      `create data: broken source URL for r1`,
      `create data: broken source URL for r1`,
    ]);

    const limited = fakeRunner(existing);
    const capped = await openDeadSourceIssues(report([fresh, second]), limited.runner, { maxOpen: 1, now });
    assert.equal(capped.opened.length, 1);

    const dry = fakeRunner(existing);
    const dryResult = await openDeadSourceIssues(report([still, fresh]), dry.runner, { dryRun: true, now });
    assert.deepEqual(dry.log, []);
    assert.equal(dryResult.opened.length, 1);
    assert.deepEqual(dryResult.closed, [1]);

    const plain = fakeRunner(existing, false);
    const noMutators = await openDeadSourceIssues(report([still]), plain.runner, {});
    assert.deepEqual(noMutators.skipped, [still]);
    assert.deepEqual(noMutators.closed, []);

    const old = new Date(now.getTime() - 48 * 3_600_000).toISOString();
    const recent = new Date(now.getTime() - 3_600_000).toISOString();
    const lock: SourceLock = {
      schemaVersion: "ebb.source-lock.v1",
      sources: {
        [fresh]: { finalUrl: fresh, title: null, checkedAt: "2026-01-01" },
        [second]: { finalUrl: second, title: null, checkedAt: "2026-01-01", firstFailedAt: recent },
        [`${base}/third`]: { finalUrl: `${base}/third`, title: null, checkedAt: "2026-01-01", firstFailedAt: old },
      },
    };
    const gated = fakeRunner([]);
    const gatedResult = await openDeadSourceIssues(
      report([fresh, second, `${base}/third`, `${base}/unlocked`]),
      gated.runner,
      {
        lock,
        now,
      },
    );
    assert.deepEqual(gatedResult.skipped, [fresh, second, `${base}/unlocked`]);
    assert.equal(gatedResult.opened.length, 1);
    assert.equal(lock.sources[fresh]!.firstFailedAt, now.toISOString());
  });

  async function fakeBin(): Promise<{ dir: string; log: string; restore: () => void }> {
    const dir = await mkdtemp(join(tmpdir(), "ebb-fake-bin-"));
    const log = join(dir, "calls.log");
    const script = `#!/bin/sh
echo "$0 $@" >> "${log}"
case "$1 $2" in
  "issue list") echo '[{"number":9,"title":"t","body":"b","state":"OPEN"}]' ;;
  "issue create") echo "https://github.com/o/r/issues/42" ;;
  "pr create") echo "https://github.com/o/r/pull/7" ;;
esac
`;
    for (const name of ["gh", "git"]) {
      await writeFile(join(dir, name), script);
      await chmod(join(dir, name), 0o755);
    }
    const original = process.env.PATH;
    process.env.PATH = `${dir}${delimiter}${original}`;
    return {
      dir,
      log,
      restore: () => {
        process.env.PATH = original;
      },
    };
  }

  test("defaultGitHubRunner drives the gh CLI", async () => {
    const bin = await fakeBin();
    try {
      const listed = await defaultGitHubRunner.listExisting("o/r");
      assert.equal(listed[0]!.number, 9);
      assert.equal((await defaultGitHubRunner.listExisting()).length, 1);
      assert.equal(await defaultGitHubRunner.createIssue({ title: "T", body: "B", labels: ["a", "b"] }, "o/r"), 42);
      await defaultGitHubRunner.updateIssue!(9, { body: "new" }, "o/r");
      await defaultGitHubRunner.closeIssue!(9, "done", "o/r");
      await defaultGitHubRunner.updateIssue!(9, { body: "new" });
      await defaultGitHubRunner.closeIssue!(9, "done");
      const calls = await readFile(bin.log, "utf8");
      assert.match(calls, /issue create --title T --body B --label a --label b --repo o\/r/);
      assert.match(calls, /issue edit 9/);
      assert.match(calls, /issue close 9/);
    } finally {
      bin.restore();
      await rm(bin.dir, { recursive: true, force: true });
    }
  });

  test("proposeDateBumps writes the lock and opens a pull request", async () => {
    const bin = await fakeBin();
    const dir = await mkdtemp(join(tmpdir(), "ebb-bump-"));
    try {
      const lockPath = join(dir, "sources.lock.json");
      const lock: SourceLock = {
        schemaVersion: "ebb.source-lock.v1",
        sources: {
          [`${base}/good`]: { finalUrl: `${base}/good`, title: "G", checkedAt: "2026-01-01" },
          [`${base}/today`]: { finalUrl: `${base}/today`, title: "T", checkedAt: "2026-12-07" },
          [`${base}/bad`]: { finalUrl: `${base}/bad`, title: "B", checkedAt: "2026-01-01" },
          [`${base}/dead`]: { finalUrl: `${base}/dead`, title: "D", checkedAt: "2026-01-01" },
        },
      };
      const observations = new Map<string, SourceObservation>([
        [`${base}/good`, ok("G", undefined, { finalUrl: `${base}/good` })],
        [`${base}/today`, ok("T", undefined, { finalUrl: `${base}/today` })],
        [`${base}/bad`, ok("B", undefined, { finalUrl: `${base}/bad` })],
        [`${base}/dead`, { status: 404, finalUrl: null, title: null }],
      ]);
      const emptyReport = {
        unreachable: [{ url: `${base}/dead` }],
        changed: [{ url: `${base}/bad` }],
        blocked: [],
        unrecorded: [],
        "date-missing": [],
        "date-changed": [],
        "archived-only": [],
      } as unknown as SourceReport;

      const dry = await proposeDateBumps(emptyReport, lock, observations, now, lockPath, { dryRun: true });
      assert.deepEqual(dry, { bumpedCount: 1, message: "Dry run: 1 sources to bump." });

      const nothing = await proposeDateBumps(emptyReport, lock, new Map(), now, lockPath);
      assert.equal(nothing.message, "Nothing to bump.");

      const sparse = { unreachable: [], changed: [], blocked: [], unrecorded: [] } as unknown as SourceReport;
      const live = await proposeDateBumps(sparse, lock, observations, now, lockPath, { repo: "o/r" });
      assert.equal(live.bumpedCount, 2);
      assert.match(live.message, /Opened PR: https:\/\/github.com\/o\/r\/pull\/7/);
      assert.match(await readFile(lockPath, "utf8"), /2026-12-07/);
      assert.match(await readFile(bin.log, "utf8"), /pr create[\s\S]*--repo o\/r/);
    } finally {
      bin.restore();
      await rm(bin.dir, { recursive: true, force: true });
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("proposeDateBumps reports a branch when git cannot push", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ebb-bump-fail-"));
    const original = process.env.PATH;
    try {
      await writeFile(join(dir, "git"), "#!/bin/sh\nexit 1\n");
      await chmod(join(dir, "git"), 0o755);
      process.env.PATH = `${dir}${delimiter}${original}`;
      const lock: SourceLock = {
        schemaVersion: "ebb.source-lock.v1",
        sources: { [`${base}/good`]: { finalUrl: `${base}/good`, title: "G", checkedAt: "2026-01-01" } },
      };
      const observations = new Map([[`${base}/good`, ok("G", undefined, { finalUrl: `${base}/good` })]]);
      const sparse = { unreachable: [], changed: [], blocked: [], unrecorded: [] } as unknown as SourceReport;
      const result = await proposeDateBumps(sparse, lock, observations, now, join(dir, "lock.json"));
      assert.match(result.message, /Created branch with bumps/);
    } finally {
      process.env.PATH = original;
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("main supports lock updates, issue and pull request flows, summaries and argument errors", async () => {
    const bin = await fakeBin();
    const dir = await mkdtemp(join(tmpdir(), "ebb-main-cov-"));
    const out: string[] = [];
    mock.method(process.stdout, "write", (chunk: string | Uint8Array) => {
      out.push(String(chunk));
      return true;
    });
    const errors: string[] = [];
    mock.method(process.stderr, "write", (chunk: string | Uint8Array) => {
      errors.push(String(chunk));
      return true;
    });
    stubFetch((url) =>
      url.endsWith("/dead") ? new Response("", { status: 404 }) : new Response("<title>Docs</title>"),
    );
    try {
      const rules = [
        makeRule("npm.package.up.deprecated", `${base}/up`),
        makeRule("npm.package.down.deprecated", `${base}/dead`),
      ];
      await writeFile(join(dir, "npm.json"), JSON.stringify(registryOf(rules)));
      await writeFile(join(dir, "notes.txt"), "not a registry");
      const old = new Date(now.getTime() - 72 * 3_600_000).toISOString();
      const lockPath = join(dir, "sources.lock.json");
      await writeFile(
        lockPath,
        JSON.stringify({
          schemaVersion: "ebb.source-lock.v1",
          sources: {
            [`${base}/up`]: { finalUrl: `${base}/up`, title: "Docs", checkedAt: "2026-01-01" },
            [`${base}/dead`]: { finalUrl: `${base}/dead`, title: "x", checkedAt: "2026-01-01", firstFailedAt: old },
          },
        }),
      );
      const summary = join(dir, "summary.md");
      const reportPath = join(dir, "report.json");
      const code = await main([
        "--registry-dir",
        dir,
        "--now",
        now.toISOString(),
        "--timeout",
        "1000",
        "--concurrency",
        "2",
        "--out",
        reportPath,
        "--summary",
        summary,
        "--update-lock",
        "--open-issues",
        "--max-open-issues",
        "3",
        "--repo",
        "o/r",
        "--propose-pr",
        "--fail-on",
        "unreachable",
      ]);
      assert.equal(code, 1);
      assert.match(errors.join(""), /Needs review: unreachable/);
      assert.match(out.join(""), /Updated .*sources\.lock\.json/);
      assert.match(out.join(""), /Opened 1, updated 0, closed 0 dead source issues/);
      assert.match(await readFile(summary, "utf8"), /Source freshness/);
      assert.equal(JSON.parse(await readFile(reportPath, "utf8")).unreachable.length, 1);
      assert.match(await readFile(bin.log, "utf8"), /issue create/);

      out.length = 0;
      const dry = await main([
        "--registry-dir",
        dir,
        "--lock",
        join(dir, "none.json"),
        "--open-issues",
        "--dry-run",
        "--propose-pr",
      ]);
      assert.equal(dry, 0);
      assert.match(out.join(""), /Source freshness/);

      await assert.rejects(main(["stray"]), /Unexpected argument/);
      await assert.rejects(main(["--out"]), /needs a value/);
      await assert.rejects(main(["--fail-on", "nope"]), /Unknown --fail-on category/);
      await writeFile(join(dir, "bad.lock.json"), JSON.stringify({ schemaVersion: "other" }));
      await assert.rejects(
        main(["--registry-dir", dir, "--lock", join(dir, "bad.lock.json")]),
        /Unsupported source lock/,
      );
    } finally {
      bin.restore();
      await rm(bin.dir, { recursive: true, force: true });
      await rm(dir, { recursive: true, force: true });
    }
  });
});
