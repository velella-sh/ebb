import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { pypiHttpContext } from "../../tools/importers/pypi-http.js";
import { ImporterError, type ImporterContext } from "../../tools/importers/types.js";

const SIMPLE = "https://pypi.org/simple/demo/";
const JSON_URL = "https://pypi.org/pypi/demo/json";

const inner = (calls: string[] = []): ImporterContext => ({
  now: new Date("2026-12-09T00:00:00Z"),
  async fetchText(url) {
    calls.push(url);
    return "passthrough";
  },
});

function make(responses: (Response | Error)[], directory?: string, preserve = false) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const waits: number[] = [];
  const request = (async (url: string, init: RequestInit) => {
    requests.push({ url, headers: init.headers as Record<string, string> });
    const next = responses.shift();
    if (!next) throw new Error("unexpected request");
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  const wait = async (ms: number) => void waits.push(ms);
  return { context: pypiHttpContext(inner(), directory, request, wait, preserve), requests, waits };
}

const simpleBody = JSON.stringify({
  name: "demo",
  meta: { "api-version": "1.4" },
  "project-status": { status: "archived" },
  files: [{ big: true }],
});

test("non-PyPI URLs and POSTs fall through to the wrapped context", async () => {
  const calls: string[] = [];
  const context = pypiHttpContext(inner(calls));
  assert.equal(await context.fetchText("https://example.com/x"), "passthrough");
  assert.equal(await context.fetchText(SIMPLE, { body: "{}" }), "passthrough");
  assert.deepEqual(calls, ["https://example.com/x", SIMPLE]);
});

test("Simple responses are reduced to status fields and cached with their ETag", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-pypi-http-"));
  try {
    const first = make([new Response(simpleBody, { headers: { etag: '"abc"' } })], directory);
    const body = JSON.parse(await first.context.fetchText(SIMPLE));
    assert.deepEqual(body, {
      name: "demo",
      meta: { "api-version": "1.4" },
      "project-status": { status: "archived" },
      files: [{}],
    });
    assert.deepEqual(await readdir(directory), ["simple-demo.json"]);
    assert.equal(first.requests[0]!.headers["accept"], "application/json");

    const second = make([new Response(null, { status: 304 })], directory);
    const again = await second.context.fetchText(SIMPLE, { accept: "application/vnd.pypi.simple.v1+json" });
    assert.equal(JSON.parse(again).name, "demo");
    assert.equal(second.requests[0]!.headers["if-none-match"], '"abc"');
    assert.equal(second.requests[0]!.headers["accept"], "application/vnd.pypi.simple.v1+json");

    await writeFile(join(directory, "simple-demo.json"), "not json");
    const third = make([new Response(simpleBody)], directory);
    await third.context.fetchText(SIMPLE);
    assert.equal(third.requests[0]!.headers["if-none-match"], undefined);
    await writeFile(join(directory, "simple-demo.json"), JSON.stringify({ etag: 1 }));
    const fourth = make([new Response(simpleBody)], directory);
    await fourth.context.fetchText(SIMPLE);
    assert.equal(fourth.requests[0]!.headers["if-none-match"], undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("JSON release responses keep only importer fields unless claims are preserved", async () => {
  const release = JSON.stringify({
    info: {
      name: "demo",
      classifiers: ["Development Status :: 7 - Inactive"],
      summary: "s",
      version: "1",
      description: "huge",
    },
    urls: [{ upload_time_iso_8601: "2026-01-01T00:00:00Z", url: "x" }],
  });
  const compact = await make([new Response(release)]).context.fetchText(JSON_URL);
  assert.deepEqual(JSON.parse(compact), {
    info: { name: "demo", classifiers: ["Development Status :: 7 - Inactive"], summary: "s", version: "1" },
    urls: [{ upload_time_iso_8601: "2026-01-01T00:00:00Z" }],
  });
  assert.equal(await make([new Response(release)], undefined, true).context.fetchText(JSON_URL), release);
  const active = JSON.stringify({ info: { name: "demo", classifiers: [] }, urls: "x" });
  assert.equal(
    JSON.parse(await make([new Response(active)], undefined, true).context.fetchText(JSON_URL)).urls.length,
    0,
  );
  assert.equal(await make([new Response(simpleBody)], undefined, true).context.fetchText(SIMPLE), simpleBody);
});

test("Simple file markers survive compacting and yanked files preserve the raw claim body", async () => {
  const body = JSON.stringify({
    name: "demo",
    files: [
      {
        filename: "demo-1.0-py3-none-any.whl",
        hashes: { sha256: "a".repeat(64) },
        yanked: "Broken wheel",
        url: "x",
      },
      { filename: "demo-1.0.tar.gz", hashes: { sha256: "b".repeat(64) }, yanked: false },
      { filename: "demo-0.9.tar.gz", hashes: { sha256: "c".repeat(64) } },
    ],
  });
  const compact = JSON.parse(await make([new Response(body)]).context.fetchText(SIMPLE)) as {
    files: Record<string, unknown>[];
  };
  assert.deepEqual(compact.files, [
    { filename: "demo-1.0-py3-none-any.whl", hashes: { sha256: "a".repeat(64) }, yanked: "Broken wheel" },
    { filename: "demo-1.0.tar.gz", hashes: { sha256: "b".repeat(64) }, yanked: false },
    { filename: "demo-0.9.tar.gz", hashes: { sha256: "c".repeat(64) } },
  ]);
  const raw = await make([new Response(body)], undefined, true).context.fetchText(SIMPLE);
  assert.equal(raw, body);
  const html = `<a href="https://files.pythonhosted.org/x/demo-1.0.tar.gz#sha256=${"d".repeat(64)}" data-yanked="">demo-1.0.tar.gz</a>`;
  const parsed = JSON.parse(await make([new Response(html)]).context.fetchText(SIMPLE)) as {
    files: Record<string, unknown>[];
  };
  assert.equal(parsed.files[0]?.yanked, "");
  assert.equal(parsed.files[0]?.hashes && (parsed.files[0]?.hashes as { sha256: string }).sha256, "d".repeat(64));
});

test("invalid JSON and wrong shapes are rejected", async () => {
  await assert.rejects(make([new Response("<html>")]).context.fetchText(SIMPLE), /No Simple API file links/);
  await assert.rejects(make([new Response("{")]).context.fetchText(SIMPLE), /not valid JSON/);
  await assert.rejects(make([new Response("[]")]).context.fetchText(SIMPLE), /Invalid PyPI Simple project response/);
  await assert.rejects(make([new Response("null")]).context.fetchText(JSON_URL), /Invalid PyPI JSON project response/);
});

test("network errors and 5xx responses are retried, then reported", async () => {
  const ok = new Response(simpleBody);
  const recovered = make([new Error("reset"), new Response("x", { status: 500 }), ok]);
  assert.equal(JSON.parse(await recovered.context.fetchText(SIMPLE)).name, "demo");
  assert.equal(recovered.requests.length, 3);
  assert.ok(recovered.waits.includes(1000));
  assert.ok(recovered.waits.includes(2000));

  const failing = make([new Error("a"), new Error("b"), new Error("final")]);
  await assert.rejects(failing.context.fetchText(SIMPLE), /GET .* failed: final/);
  const notFound = make([new Response("x", { status: 404 })]);
  await assert.rejects(notFound.context.fetchText(SIMPLE), (error) => {
    assert.ok(error instanceof ImporterError);
    assert.match(error.message, /HTTP 404/);
    return true;
  });
  assert.equal(notFound.requests.length, 1);
});

test("403, long cool-downs and a third 429 pause the scan", async () => {
  await assert.rejects(
    make([new Response("x", { status: 403 })]).context.fetchText(SIMPLE),
    /PyPI scan paused: .*HTTP 403/,
  );
  await assert.rejects(
    make([new Response("x", { status: 429, headers: { "retry-after": "500" } })]).context.fetchText(SIMPLE),
    /retry after 500s/,
  );
  const date = new Date(Date.now() + 5_000).toUTCString();
  const throttled = make([
    new Response("x", { status: 429, headers: { "retry-after": date } }),
    new Response("x", { status: 503, headers: { "retry-after": "garbage" } }),
    new Response("x", { status: 429 }),
  ]);
  await assert.rejects(throttled.context.fetchText(SIMPLE), /PyPI scan paused: .*HTTP 429; retry after 4s/);
  assert.equal(throttled.requests.length, 3);
  assert.ok(throttled.waits.some((ms) => ms >= 1000 && ms <= 5000));
});
