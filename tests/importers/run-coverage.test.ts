import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, mock, test } from "node:test";
import { execute, liveContext, main } from "../../tools/importers/run.js";
import type { Importer } from "../../tools/importers/types.js";

afterEach(() => mock.restoreAll());

type Call = { url: string; init: RequestInit };

function stubFetch(handler: (call: Call, index: number) => Response | Promise<Response>): Call[] {
  const calls: Call[] = [];
  mock.method(globalThis, "fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    calls.push(call);
    return handler(call, calls.length - 1);
  });
  return calls;
}

test("liveContext sends identifying headers and reads the response text", async () => {
  const calls = stubFetch(() => new Response("hello"));
  const context = liveContext(new Date("2026-12-07"));
  assert.equal(await context.fetchText("https://example.com/a", { accept: "text/x" }), "hello");
  const headers = calls[0]!.init.headers as Record<string, string>;
  assert.equal(headers.accept, "text/x");
  assert.match(headers["user-agent"]!, /ebb-importer/);
  assert.equal(calls[0]!.init.method, "GET");

  await context.fetchText("https://example.com/post", { body: "{}", redirect: "error" });
  assert.equal(calls[1]!.init.method, "POST");
  assert.equal((calls[1]!.init.headers as Record<string, string>)["content-type"], "application/json");
  assert.equal(calls[1]!.init.redirect, "error");
});

test("liveContext retries server errors and stops at client errors", async () => {
  const context = liveContext(new Date("2026-12-07"));
  let calls = stubFetch((_call, index) => (index === 0 ? new Response("no", { status: 503 }) : new Response("ok")));
  assert.equal(await context.fetchText("https://example.com/flaky"), "ok");
  assert.equal(calls.length, 2);

  mock.restoreAll();
  calls = stubFetch(() => new Response("no", { status: 404 }));
  await assert.rejects(
    context.fetchText("https://example.com/missing"),
    /GET https:\/\/example\.com\/missing failed: HTTP 404/,
  );
  assert.equal(calls.length, 1);

  mock.restoreAll();
  calls = stubFetch(() => new Response("no", { status: 500 }));
  await assert.rejects(context.fetchText("https://example.com/down"), /HTTP 500/);
  assert.equal(calls.length, 2);

  mock.restoreAll();
  calls = stubFetch(() => {
    throw new Error("socket hang up");
  });
  await assert.rejects(context.fetchText("https://example.com/boom"), /socket hang up/);
  assert.equal(calls.length, 2);
});

test("liveContext follows only same-origin permanent redirects and authenticates GitHub API calls", async () => {
  const context = liveContext(new Date("2026-12-07"), 5_000, "token-1");
  let calls = stubFetch((_call, index) =>
    index === 0 ? new Response(null, { status: 301, headers: { location: "/repos/new/name" } }) : new Response("moved"),
  );
  assert.equal(await context.fetchText("https://api.github.com/repos/old/name", { redirect: "same-origin" }), "moved");
  assert.equal(calls.length, 2);
  assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, "Bearer token-1");
  assert.equal(calls[0]!.init.redirect, "manual");
  assert.equal(calls[1]!.url, "https://api.github.com/repos/new/name");
  assert.equal(calls[1]!.init.redirect, "error");

  mock.restoreAll();
  calls = stubFetch(() => new Response(null, { status: 308, headers: { location: "https://evil.example/x" } }));
  await assert.rejects(context.fetchText("https://example.com/a", { redirect: "same-origin" }), /HTTP 308/);
  assert.equal(calls.length, 1);
  assert.equal((calls[0]!.init.headers as Record<string, string>).authorization, undefined);

  mock.restoreAll();
  calls = stubFetch(() => new Response(null, { status: 301 }));
  await assert.rejects(context.fetchText("https://example.com/a", { redirect: "same-origin" }), /HTTP 301/);
});

const empty = (id: string): Importer => ({
  id,
  ecosystem: "demo",
  description: "demo",
  sources: [],
  async import(context) {
    await context.fetchText("https://example.com/data");
    return { notes: [], rules: [] };
  },
});

test("execute records live reads, wraps PyPI importers, and rejects conflicting options", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-run-live-"));
  try {
    stubFetch(() => new Response("payload"));
    const recording = join(dir, "recording.json");
    const result = await execute(empty("declared"), { record: recording, now: "2026-12-07" });
    assert.equal(result.observedAt, "2026-12-07");
    const saved = JSON.parse(await readFile(recording, "utf8"));
    assert.equal(saved.responses[0].url, "https://example.com/data");

    const replayed = await execute(empty("declared"), { replay: recording });
    assert.equal(replayed.importer, "declared");
    await assert.rejects(execute(empty("other"), { replay: recording }), /Recording is for "declared"/);
    await assert.rejects(
      execute({ ...empty("declared"), import: async () => ({ notes: [], rules: [] }) }, { replay: recording }),
      /no longer reads/,
    );

    await assert.rejects(execute(empty("declared"), { record: recording, replay: recording }), /not both/);
    await assert.rejects(execute(empty("declared"), { now: "yesterday" }), /--now must be a date/);

    const pypi = await execute(empty("pypi-status"), { pypiCache: join(dir, "cache"), now: "2026-12-07" });
    assert.equal(pypi.importer, "pypi-status");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("main rejects selection flags used with the wrong importer", async () => {
  await assert.rejects(main(["nope"]), /Unknown importer "nope"/);
  await assert.rejects(main(["ci-images-1", "--go-selection", "x.json"]), /only supported by go-2/);
  await assert.rejects(main(["ci-images-1", "--terraform-snapshots", "x"]), /only supported by terraform-3/);
  await assert.rejects(main(["ci-images-1", "--nuget-selection", "x.json"]), /only supported by dotnet-2/);
  await assert.rejects(main(["ci-images-1", "--gate-website", "x"]), /only supported by kubernetes-gates/);
  await assert.rejects(
    main(["kubernetes-gates", "--gate-website", "x", "--record", "r.json"]),
    /Kubernetes gate recorder/,
  );
});

test("main loads selection files before running the matching importer", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-run-selection-"));
  try {
    const missing = join(dir, "missing.json");
    await assert.rejects(main(["pypi-status", "--pypi-selection", missing]), /ENOENT/);
    await assert.rejects(main(["go-2", "--go-selection", missing]), /ENOENT/);
    await assert.rejects(main(["terraform-3", "--terraform-snapshots", missing]), /ENOENT/);
    await assert.rejects(main(["dotnet-2", "--nuget-selection", missing]), /ENOENT/);
    const short = join(dir, "short.json");
    await writeFile(short, JSON.stringify({}));
    await assert.rejects(main(["dotnet-2", "--nuget-selection", short]));
    await assert.rejects(main(["kubernetes-gates", "--gate-website", dir]));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
