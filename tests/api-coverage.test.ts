import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_STATIC_API_BASE_URL,
  fetchComponent,
  fetchMeta,
  fetchRule,
  fetchSingleRule,
  fetchUpcoming,
  purlToApiPath,
} from "../src/api.js";

function jsonFetch(body: unknown, calls: string[] = []): typeof fetch {
  return (async (url: string) => {
    calls.push(String(url));
    return { ok: true, status: 200, statusText: "OK", json: async () => body };
  }) as unknown as typeof fetch;
}

const status = (code: number): typeof fetch =>
  (async () => ({ ok: code < 400, status: code, statusText: "X", json: async () => ({}) })) as unknown as typeof fetch;

test("purlToApiPath handles parsed purls, namespaces and plain strings", () => {
  assert.equal(purlToApiPath("pkg:npm/request"), "npm/request.json");
  assert.equal(purlToApiPath("pkg:npm/%40angular/core@12.0.0"), "npm/@angular/core.json");
  assert.equal(purlToApiPath("github/actions/checkout"), "github/actions/checkout.json");
  assert.equal(purlToApiPath("github/actions/checkout.json"), "github/actions/checkout.json");
  assert.equal(purlToApiPath("left-pad"), "npm/left-pad.json");
  assert.equal(purlToApiPath({ type: "pypi", name: "a%ZZ", namespace: "x%ZZ/y" } as never), "pypi/x%ZZ/y/a%ZZ.json");
});

test("purlToApiPath falls back for strings parsePurl rejects", () => {
  assert.equal(purlToApiPath("  pkg:foo "), "npm/pkg:foo.json");
});

test("fetch helpers build URLs, trim trailing slashes and return documents", async () => {
  const calls: string[] = [];
  const f = jsonFetch({ ok: 1 }, calls);
  const base = "https://example.test/api///";
  assert.deepEqual(await fetchMeta({ baseUrl: base, fetch: f }), { ok: 1 });
  await fetchUpcoming({ baseUrl: base, fetch: f, timeout: 0 });
  await fetchSingleRule("npm.a/b", { baseUrl: base, fetch: f });
  await fetchComponent("pkg:npm/request", { baseUrl: base, fetch: f });
  assert.deepEqual(calls, [
    "https://example.test/api/meta.json",
    "https://example.test/api/upcoming.json",
    "https://example.test/api/rules/npm.a%2Fb.json",
    "https://example.test/api/npm/request.json",
  ]);
  const defaults: string[] = [];
  await fetchMeta({ fetch: jsonFetch({}, defaults) });
  assert.equal(defaults[0], `${DEFAULT_STATIC_API_BASE_URL}/meta.json`);
});

test("404 returns null for every helper; other errors throw", async () => {
  const opts = { fetch: status(404) };
  assert.equal(await fetchMeta(opts), null);
  assert.equal(await fetchUpcoming(opts), null);
  assert.equal(await fetchSingleRule("x", opts), null);
  assert.equal(await fetchComponent("pkg:npm/x", opts), null);
  assert.equal(await fetchRule("pkg:npm/x", opts), null);
  await assert.rejects(() => fetchMeta({ fetch: status(500) }), /HTTP 500/);
});

test("fetch retries once on failure and rethrows the first error", async () => {
  let n = 0;
  const flaky = (async () => {
    n += 1;
    if (n === 1) throw new Error("boom");
    return { ok: true, status: 200, statusText: "OK", json: async () => ({ v: 1 }) };
  }) as unknown as typeof fetch;
  assert.deepEqual(await fetchMeta({ fetch: flaky }), { v: 1 });
  const bad = (async () => {
    throw new Error("first");
  }) as unknown as typeof fetch;
  await assert.rejects(() => fetchMeta({ fetch: bad }), /first/);
});

test("EBB_OFFLINE and missing global fetch are typed errors", async () => {
  const prevOffline = process.env.EBB_OFFLINE;
  process.env.EBB_OFFLINE = "1";
  try {
    await assert.rejects(() => fetchMeta({ fetch: jsonFetch({}) }), /EBB_OFFLINE/);
  } finally {
    if (prevOffline === undefined) delete process.env.EBB_OFFLINE;
    else process.env.EBB_OFFLINE = prevOffline;
  }
  const original = globalThis.fetch;
  (globalThis as { fetch?: unknown }).fetch = undefined;
  try {
    await assert.rejects(() => fetchMeta(), /No global fetch/);
  } finally {
    globalThis.fetch = original;
  }
});

test("fetchRule filters by version and asOf", async () => {
  const rules = [
    { id: "a", vers: "vers:npm/<2.0.0", deadline: "2020-01-01" },
    { id: "b", vers: "vers:npm/>=2.0.0", deadline: "2030-01-01" },
    { id: "c", vers: "bad vers" },
  ];
  const f = jsonFetch({ rules });
  const ids = (r: { id: string }[] | null) => (r ?? []).map((x) => x.id);
  assert.deepEqual(ids((await fetchRule("pkg:npm/x", { fetch: f })) as never), ["a", "b", "c"]);
  assert.deepEqual(ids((await fetchRule("pkg:npm/x@1.0.0", { fetch: f })) as never), ["a"]);
  assert.deepEqual(ids((await fetchRule("pkg:npm/x", { fetch: f, asOf: "2025-01-01" })) as never), ["a", "c"]);
  assert.deepEqual(ids((await fetchRule("pkg:npm/x", { fetch: f, asOf: new Date("2031-01-01") })) as never), [
    "a",
    "b",
    "c",
  ]);
});
