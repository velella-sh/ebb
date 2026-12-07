import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, mock, test } from "node:test";
import type { Drift } from "../../tools/vendor-drift/compare.js";
import { freshCapture, prBody, updateDraftFiles } from "../../tools/vendor-drift/propose.js";

const SOURCE = "https://example.com/lifecycle#section";
const CLEAN = "https://example.com/lifecycle";
const TODAY = "2026-12-07";
const STAMP = "20261207123456";

afterEach(() => mock.restoreAll());

const availability = (url: string, timestamp: string) =>
  Response.json({ archived_snapshots: { closest: { available: true, url, timestamp, status: "200" } } });

function stubFetch(handler: (url: string) => Response | Promise<Response>): string[] {
  const calls: string[] = [];
  mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    return handler(url);
  });
  return calls;
}

function playback(finalUrl: string, status = 200, body = "x"): Response {
  const response = new Response(body, { status });
  Object.defineProperty(response, "url", { value: finalUrl });
  return response;
}

test("prBody renders placeholders and escapes pipes", () => {
  const changes = [
    { target: { ruleId: "a.b" }, previous: null, observed: "2027-01-01", evidence: "x | y", dayPrecision: true },
  ] as Drift[];
  const body = prBody(CLEAN, changes, { url: "https://web.archive.org/x", day: TODAY });
  assert.match(body, /\| a\.b \| — \| — \| 2027-01-01 \| x &#124; y \|/);
});

test("freshCapture returns a verified capture when the snapshot is from today", async () => {
  const snapshot = `http://web.archive.org/web/${STAMP}/${CLEAN}`;
  const calls = stubFetch((url) => {
    if (url.startsWith("https://archive.org/wayback/available")) return availability(snapshot, STAMP);
    return playback(`https://web.archive.org/web/${STAMP}id_/${CLEAN}`, 200, "<html>ok</html>");
  });
  const result = await freshCapture(SOURCE, TODAY);
  assert.equal(result?.content, "<html>ok</html>");
  assert.deepEqual(result?.capture, { url: `https://web.archive.org/web/${STAMP}/${CLEAN}`, day: TODAY });
  assert.equal(calls.length, 2);
});

test("freshCapture requests a new capture when the snapshot is stale and still rejects it", async () => {
  const stale = "20200101123456";
  const calls = stubFetch((url) => {
    if (url.startsWith("https://archive.org/wayback/available"))
      return availability(`http://web.archive.org/web/${stale}/${CLEAN}`, stale);
    return new Response(null, { status: 302 });
  });
  assert.equal(await freshCapture(SOURCE, TODAY), null);
  assert.ok(calls.some((url) => url.startsWith("https://web.archive.org/save/")));
});

test("freshCapture tolerates a failing save request", async () => {
  stubFetch((url) => {
    if (url.startsWith("https://archive.org/wayback/available")) return Response.json({});
    return new Response(null, { status: 500 });
  });
  assert.equal(await freshCapture(SOURCE, TODAY), null);
});

for (const [name, snapshot, stamp] of [
  ["a foreign host", `http://example.org/web/${STAMP}/${CLEAN}`, STAMP],
  ["a midnight placeholder timestamp", `http://web.archive.org/web/20261207000000/${CLEAN}`, "20261207000000"],
  ["a different source URL", `http://web.archive.org/web/${STAMP}/https://example.com/other`, STAMP],
  ["a non-timestamp path", "http://web.archive.org/other/path", STAMP],
] as const) {
  test(`freshCapture rejects ${name}`, async () => {
    stubFetch(() => availability(snapshot, stamp));
    assert.equal(await freshCapture(SOURCE, TODAY), null);
  });
}

for (const [name, status, finalUrl] of [
  ["a failed playback", 404, `https://web.archive.org/web/${STAMP}id_/${CLEAN}`],
  ["a redirected playback", 200, "https://web.archive.org/web/20250101000001id_/other"],
] as const) {
  test(`freshCapture rejects ${name}`, async () => {
    stubFetch((url) => {
      if (url.startsWith("https://archive.org/wayback/available"))
        return availability(`http://web.archive.org/web/${STAMP}/${CLEAN}`, STAMP);
      return playback(finalUrl, status);
    });
    assert.equal(await freshCapture(SOURCE, TODAY), null);
  });
}

test("updateDraftFiles edits deadlines, evidence and iCal sequence", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-propose-"));
  try {
    await mkdir(join(dir, "registry"));
    const rule = (id: string, extra: object = {}) => ({
      id,
      deadline: "2026-01-01",
      sources: [{ url: CLEAN }],
      ...extra,
    });
    const registry = {
      rules: [rule("one"), rule("two", { "x-ical": { sequence: 2 } }), { id: "untouched", sources: [] }],
    };
    await writeFile(join(dir, "registry", "eco.json"), JSON.stringify(registry));
    const changes = [
      { target: { ruleId: "one" }, observed: "2027-02-02" },
      { target: { ruleId: "two", releaseLine: "1.x" }, observed: "2027-03-03" },
    ] as Drift[];
    const registries = new Map([
      ["one", "eco"],
      ["two", "eco"],
    ]);
    const capture = { url: "https://web.archive.org/c", day: TODAY };
    const files = await updateDraftFiles(dir, CLEAN, changes, capture, registries);
    assert.deepEqual(files, ["registry/eco.json"]);
    const out = JSON.parse(await readFile(join(dir, "registry", "eco.json"), "utf8"));
    assert.equal(out.rules[0].deadline, "2027-02-02");
    assert.equal(out.rules[0]["x-ical"].sequence, 1);
    assert.equal(out.rules[1]["x-release-line-deadlines"]["1.x"], "2027-03-03");
    assert.equal(out.rules[1]["x-ical"].sequence, 3);
    assert.equal(out.rules[1].sources[0].archivedAt, TODAY);
    assert.equal(out.rules[2]["x-ical"], undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
