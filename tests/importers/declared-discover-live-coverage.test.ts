import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, mock, test } from "node:test";
import { promisify } from "node:util";
import { discoverDeclarations, main, publicSearchPage, searchUrl } from "../../tools/importers/declared-discover.js";
import { changedDeclarationEntries } from "../../tools/importers/declared-review.js";
import type { DeclaredIndexEntry } from "../../tools/importers/declared-index.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const exec = promisify(execFile);

afterEach(() => mock.restoreAll());

const searchBody = (items: unknown[], total = items.length) => ({
  total_count: total,
  incomplete_results: false,
  items,
});
const repo = (id: unknown, isPrivate = false) => ({ repository: { id, private: isPrivate } });

function stubFetch(handler: (url: string, init: RequestInit) => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  mock.method(globalThis, "fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  });
  return calls;
}

test("searchUrl and publicSearchPage reject unsafe inputs and malformed responses", () => {
  for (const schema of [
    "http://example.com/s.json",
    "https://u:p@example.com/s",
    "https://example.com/s?x=1",
    "https://example.com/s#f",
  ]) {
    assert.throws(() => searchUrl(schema, 1), /HTTPS schema URL/);
  }
  assert.throws(() => searchUrl("https://example.com/s.json", 0), /page from 1 to 34/);
  assert.throws(() => searchUrl("https://example.com/s.json", 1.5), /page from 1 to 34/);
  assert.throws(() => searchUrl("https://example.com/s.json", 35), /page from 1 to 34/);
  for (const bad of [
    null,
    {},
    { total_count: -1, incomplete_results: false, items: [] },
    { total_count: 1, incomplete_results: "no", items: [] },
    { total_count: 1, incomplete_results: false, items: "x" },
  ]) {
    assert.throws(() => publicSearchPage(bad, 1), /invalid response/);
  }
  const page = publicSearchPage(
    searchBody([repo(5), repo(5), repo(3), repo(9, true), repo(-1), repo("x"), null, {}], 100),
    1,
  );
  assert.deepEqual(page.repositoryIds, [3, 5]);
  assert.equal(page.hasMore, true);
});

test("discoverDeclarations rejects an invalid recorded result", async () => {
  const context = (body: unknown) =>
    ({ now: new Date(), fetchText: async () => JSON.stringify(body) }) as unknown as ImporterContext;
  for (const bad of [
    null,
    { incomplete: "x", hasMore: false, repositoryIds: [] },
    { incomplete: false, hasMore: 1, repositoryIds: [] },
    { incomplete: false, hasMore: false, repositoryIds: "x" },
    { incomplete: false, hasMore: false, repositoryIds: [0] },
  ]) {
    await assert.rejects(discoverDeclarations(context(bad)), /Invalid recorded GitHub code search response/);
  }
});

test("main searches GitHub with a token, records the exchange and replays it", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-discover-"));
  try {
    const calls = stubFetch(() => Response.json(searchBody([repo(424242), repo(7, true)], 31)));
    const recording = join(dir, "recording.json");
    const report = await main(
      ["--schema-url", "https://example.com/schema.json", "--record", recording, "--page", "2"],
      "token-1",
    );
    assert.deepEqual(report.candidates, ["https://api.github.com/repositories/424242"]);
    assert.equal(report.hasMore, false);
    assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, "Bearer token-1");
    assert.equal(calls[0]!.init.redirect, "error");
    assert.match(calls[0]!.url, /page=2/);

    const direct = await main(["--schema-url", "https://example.com/schema.json"], "token-1");
    assert.equal(direct.page, 1);

    const replayed = await main(
      ["--schema-url", "https://example.com/schema.json", "--page", "2", "--replay", recording],
      undefined,
    );
    assert.deepEqual(replayed.candidates, report.candidates);

    await writeFile(
      join(dir, "other.json"),
      (await readFile(recording, "utf8")).replace('"declared-discover"', '"other"'),
    );
    await assert.rejects(main(["--replay", join(dir, "other.json")]), /Expected a declared-discover recording/);
    await assert.rejects(main(["--record", recording, "--replay", recording], "t"), /Use --record or --replay/);
    await assert.rejects(main([], ""), /Set GH_TOKEN/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("main reports GitHub search failures and refuses to send the token elsewhere", async () => {
  stubFetch(() => new Response("no", { status: 403, headers: { "x-ratelimit-remaining": "0" } }));
  await assert.rejects(main([], "t"), /HTTP 403 \(rate limit\)/);
  mock.restoreAll();
  stubFetch(() => new Response("no", { status: 429 }));
  await assert.rejects(main([], "t"), /\(rate limit\)/);
  mock.restoreAll();
  stubFetch(() => new Response("no", { status: 500 }));
  await assert.rejects(main([], "t"), (error: Error) => /HTTP 500\.$/.test(error.message));
});

test("changedDeclarationEntries returns candidates that are new or differ from the reviewed index", () => {
  const entry = (component: string, overrides: Partial<DeclaredIndexEntry> = {}): DeclaredIndexEntry => ({
    component,
    source: "https://example.com/a.json",
    form: "lifecycle.json",
    checkedAt: "2026-12-01",
    validation: "valid",
    nextEnd: null,
    ...overrides,
  });
  const reviewed = [entry("a"), entry("b"), entry("c"), entry("d"), entry("e")];
  const candidates = [
    entry("a", { checkedAt: "2026-12-07" }),
    entry("b", { source: "https://example.com/other.json" }),
    entry("c", { form: "package.json" }),
    entry("d", { validation: "invalid" }),
    entry("e", { nextEnd: "2027-01-01" }),
    entry("new"),
  ];
  assert.deepEqual(
    changedDeclarationEntries(candidates, reviewed).map(({ component }) => component),
    ["b", "c", "d", "e", "new"],
  );
});

async function review(args: string[]) {
  try {
    const result = await exec(process.execPath, ["dist/tools/importers/declared-review.js", ...args]);
    return { ...result, code: 0 };
  } catch (error) {
    const { stdout, stderr, code } = error as { stdout: string; stderr: string; code: number };
    return { stdout, stderr, code };
  }
}

test("declared-review CLI writes a pull request body only when something changed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-declared-review-"));
  try {
    const body = join(dir, "body.md");
    const draft = (extra: object) =>
      JSON.stringify({
        importer: "declared",
        ecosystem: "npm",
        observedAt: "2026-12-07",
        rules: [],
        notes: [],
        ...extra,
      });
    const write = async (name: string, content: string) => {
      const path = join(dir, name);
      await writeFile(path, content);
      return path;
    };

    assert.match((await review([])).stderr, /Usage: declared-review/);
    const wrong = await review([await write("wrong.json", draft({ importer: "npm-versions" })), body]);
    assert.equal(wrong.code, 1);
    assert.match(wrong.stderr, /Expected drafts from the declaration importer/);

    const quiet = await review([await write("quiet.json", draft({})), body]);
    assert.equal(quiet.code, 0, quiet.stderr);
    await assert.rejects(readFile(body, "utf8"), /ENOENT/);

    const entry = {
      component: "pkg:npm/brand-new-component",
      source: "https://example.com/lifecycle.json",
      form: "lifecycle.json",
      checkedAt: "2026-12-07",
      validation: "valid",
      nextEnd: null,
    };
    const changed = await review([await write("changed.json", draft({ declarationEntries: [entry] })), body]);
    assert.equal(changed.code, 10, changed.stderr);
    assert.match(await readFile(body, "utf8"), /new or changed entry: 1/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
