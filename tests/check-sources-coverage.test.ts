import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, mock, test } from "node:test";
import type { RegistryV2, RegistryV2Rule } from "../src/registry.js";
import {
  HostRateLimiter,
  checkSources,
  defaultGitHubRunner,
  evaluateJsonPointer,
  fetchGitHubFileViaApi,
  fetchObservation,
  isBotChallenge,
  main,
  normalizeGitHubBlobUrl,
  openDeadSourceIssues,
  proposeDateBumps,
  renderSummary,
  updatedLock,
} from "../tools/check-sources.js";
import type { IssueRecord, IssueRunner, SourceLock, SourceObservation, SourceReport } from "../tools/check-sources.js";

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
    const result = await fetchGitHubFileViaApi(blob, "t", respond(() => new Response("", { status })) as typeof fetch);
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
  ({ unreachable: urls.map((url) => ({ url, reason: "HTTP 404", ruleIds: ["r1", "r2"] })) }) as unknown as SourceReport;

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
  stubFetch((url) => (url.endsWith("/dead") ? new Response("", { status: 404 }) : new Response("<title>Docs</title>")));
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
