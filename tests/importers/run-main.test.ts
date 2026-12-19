import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, afterEach, mock, describe } from "node:test";
import { promisify } from "node:util";
import { main, execute, liveContext, runImporter } from "../../tools/importers/run.js";
import { type Importer, ImporterError, type ImporterContext } from "../../tools/importers/types.js";
import { distroImporters, distroSources } from "../../tools/importers/distros.js";

const run = promisify(execFile);
const script = resolve("dist/tools/importers/run.js");

const recording = resolve("tests/importers/recordings/ci-images-1.json");

test("--list prints every registered importer", async () => {
  const { stdout } = await run(process.execPath, [script, "--list"]);
  assert.match(stdout, /^ci-images-1\tci-images\t/m);
});

test("replaying an importer prints its drafts, or writes them with --out", async () => {
  const printed = await run(process.execPath, [script, "ci-images-1", "--replay", recording]);
  assert.equal(JSON.parse(printed.stdout).importer, "ci-images-1");

  const dir = await mkdtemp(join(tmpdir(), "ebb-run-"));
  try {
    const out = join(dir, "drafts.json");
    const written = await run(process.execPath, [script, "ci-images-1", "--replay", recording, "--out", out]);
    assert.equal(written.stdout, "");
    assert.equal(JSON.parse(await readFile(out, "utf8")).importer, "ci-images-1");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects missing values, a second importer id, and an empty command line", async () => {
  await assert.rejects(main(["--out"]), /--out needs a value/);
  await assert.rejects(main(["a", "b"]), /Unexpected argument "b"/);
  await assert.rejects(main([]), /Usage: run <importer-id>/);
});

describe("run scenarios", () => {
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
      index === 0
        ? new Response(null, { status: 301, headers: { location: "/repos/new/name" } })
        : new Response("moved"),
    );
    assert.equal(
      await context.fetchText("https://api.github.com/repos/old/name", { redirect: "same-origin" }),
      "moved",
    );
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
});

describe("run edge cases", () => {
  const originalFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = originalFetch;
    mock.restoreAll();
  });

  const ubuntuCsv = [
    "version,codename,series,created,release,eol,eol-server",
    "24.04 LTS,Noble,noble,2023-10-01,2024-04-25,2029-04-25,2029-05-31",
  ].join("\n");
  const ubuntu = distroImporters[0]!;
  const now = new Date("2026-12-09T10:00:00Z");

  async function withDir<T>(run: (dir: string) => Promise<T>): Promise<T> {
    const dir = await mkdtemp(join(tmpdir(), "ebb-run-"));
    try {
      return await run(dir);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  const ctx: ImporterContext = { now, fetchText: async () => ubuntuCsv };

  function custom(over: Partial<Importer> & { output?: unknown }): Importer {
    const { output, ...rest } = over;
    return {
      id: "custom",
      ecosystem: "container",
      description: "x",
      sources: [],
      import: async () => (output ?? { rules: [], notes: [] }) as never,
      ...rest,
    };
  }

  test("runImporter stamps provenance and sorts rules", async () => {
    const drafts = await runImporter(ubuntu, ctx);
    assert.equal(drafts.importer, "distro-ubuntu");
    assert.equal(drafts.observedAt, "2026-12-09");
    const [rule] = drafts.rules;
    assert.equal(rule!.provenance.importer, "distro-ubuntu");
    assert.equal(rule!.provenance.observedAt, "2026-12-09");
    assert.ok(rule!.sources.every((source) => source.accessedAt === "2026-12-09"));
  });

  test("runImporter rejects bad identities, outputs and self-assigned provenance", async () => {
    await assert.rejects(runImporter(custom({ id: "Bad_Id" }), ctx), /id must use lowercase/);
    await assert.rejects(runImporter(custom({ ecosystem: "Bad Eco" }), ctx), /ecosystem must be a lowercase slug/);
    await assert.rejects(runImporter(custom({ output: { rules: [], notes: [" "] } }), ctx), /rules and notes/);
    await assert.rejects(runImporter(custom({ output: { rules: "x", notes: [] } }), ctx), /rules and notes/);
    const [rule] = (await runImporter(ubuntu, ctx)).rules;
    await assert.rejects(runImporter(custom({ output: { rules: [rule], notes: [] } }), ctx), /must not set provenance/);
    const { provenance: _provenance, ...draft } = rule!;
    const invalid = await runImporter(
      custom({ output: { rules: [{ ...draft, deadline: "nope" }], notes: [] } }),
      ctx,
    ).catch((error: unknown) => error);
    assert.ok(invalid instanceof ImporterError);
    assert.match(invalid.message, /produced invalid draft rules/);
    const withExtras = await runImporter(
      custom({
        output: {
          rules: [],
          notes: ["n"],
          observedPurls: ["pkg:npm/a"],
          dependencyParents: { a: "b" },
          declarationEntries: [],
        },
      }),
      ctx,
    );
    assert.deepEqual(withExtras.observedPurls, ["pkg:npm/a"]);
    assert.deepEqual(withExtras.dependencyParents, { a: "b" });
    assert.deepEqual(withExtras.declarationEntries, []);
  });

  test("liveContext sends GET and POST requests with the right headers and surfaces failures", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const queue: (Response | Error)[] = [];
    globalThis.fetch = (async (url: string | URL, init: RequestInit) => {
      calls.push({ url: String(url), init });
      const next = queue.shift()!;
      if (next instanceof Error) throw next;
      return next;
    }) as typeof fetch;

    const live = liveContext(now, 1000, "tok");
    assert.equal(live.now, now);
    queue.push(new Response("hello"));
    assert.equal(await live.fetchText("https://example.com/a", { accept: "text/x", refresh: true }), "hello");
    const get = calls[0]!.init;
    assert.equal(get.method, "GET");
    assert.equal(get.cache, "reload");
    assert.equal(get.redirect, "follow");
    assert.equal((get.headers as Record<string, string>).accept, "text/x");
    assert.equal((get.headers as Record<string, string>).authorization, undefined);

    queue.push(new Response("posted"));
    await live.fetchText("https://example.com/p", { body: "{}", redirect: "error" });
    const post = calls[1]!.init;
    assert.equal(post.method, "POST");
    assert.equal(post.body, "{}");
    assert.equal(post.redirect, "error");
    assert.equal((post.headers as Record<string, string>)["content-type"], "application/json");

    queue.push(new Response("ok"));
    await live.fetchText("https://api.github.com/x", { redirect: "same-origin" });
    assert.equal((calls[2]!.init.headers as Record<string, string>).authorization, "Bearer tok");
    assert.equal(calls[2]!.init.redirect, "manual");

    queue.push(new Response("ok"));
    await live.fetchText("https://example.com/x", { redirect: "same-origin" });
    assert.equal((calls[3]!.init.headers as Record<string, string>).authorization, undefined);

    // 5xx is retried once, 4xx is not.
    calls.length = 0;
    queue.push(new Response("x", { status: 502 }), new Response("fine"));
    assert.equal(await live.fetchText("https://example.com/r"), "fine");
    assert.equal(calls.length, 2);
    calls.length = 0;
    queue.push(new Response("x", { status: 404 }));
    await assert.rejects(live.fetchText("https://example.com/r"), /GET https:\/\/example.com\/r failed: HTTP 404/);
    assert.equal(calls.length, 1);
    queue.push(new Error("a".repeat(300)), new Error("socket closed"));
    await assert.rejects(live.fetchText("https://example.com/r"), /failed: socket closed/);
  });

  test("liveContext follows one permanent same-origin redirect only", async () => {
    const urls: string[] = [];
    const queue: Response[] = [];
    globalThis.fetch = (async (url: string | URL) => {
      urls.push(String(url));
      return queue.shift()!;
    }) as typeof fetch;
    const live = liveContext(now);
    const redirect = (location: string, status = 301) => new Response(null, { status, headers: { location } });

    queue.push(redirect("/moved"), new Response("final"));
    assert.equal(await live.fetchText("https://api.example.com/old", { redirect: "same-origin" }), "final");
    assert.equal(urls.at(-1), "https://api.example.com/moved");

    urls.length = 0;
    queue.push(redirect("https://evil.example/x", 308));
    await assert.rejects(live.fetchText("https://api.example.com/old", { redirect: "same-origin" }), /HTTP 308/);
    assert.equal(urls.length, 1);
    queue.push(redirect("https://user:pw@api.example.com/x"));
    await assert.rejects(live.fetchText("https://api.example.com/old", { redirect: "same-origin" }), /HTTP 301/);
    queue.push(new Response(null, { status: 301 }));
    await assert.rejects(live.fetchText("https://api.example.com/old", { redirect: "same-origin" }), /HTTP 301/);
  });

  test("execute validates options before touching anything", async () => {
    await assert.rejects(execute(ubuntu, { record: "a", replay: "b" }), /either --record or --replay/);
    await assert.rejects(execute(ubuntu, { now: "tomorrow" }), /--now must be a date/);
  });

  test("execute runs live, records, hashes sources and replays the recording", async () => {
    const requested: string[] = [];
    globalThis.fetch = (async (url: string | URL) => {
      requested.push(String(url));
      return new Response(ubuntuCsv);
    }) as typeof fetch;
    await withDir(async (dir) => {
      const record = join(dir, "rec.json");
      const sourceHash = join(dir, "hash.txt");
      const live = await execute(ubuntu, { record, sourceHash, now: "2026-12-09" });
      assert.equal(live.rules.length, 1);
      assert.deepEqual(requested, [distroSources.ubuntu.url]);
      assert.match(await readFile(sourceHash, "utf8"), /^[a-f0-9]{64}\n$/);
      const recording = JSON.parse(await readFile(record, "utf8")) as { importer: string; recordedAt: string };
      assert.equal(recording.importer, "distro-ubuntu");
      assert.equal(recording.recordedAt, "2026-12-09");

      requested.length = 0;
      const replayed = await execute(ubuntu, { replay: record });
      assert.deepEqual(requested, []);
      assert.deepEqual(replayed, live);

      await assert.rejects(
        execute(custom({ id: "other" }), { replay: record }),
        /Recording is for "distro-ubuntu", not "other"/,
      );

      const surplus = JSON.parse(await readFile(record, "utf8"));
      surplus.responses.push({ url: "https://example.com/unused", body: "x" });
      await writeFile(record, JSON.stringify(surplus));
      await assert.rejects(execute(ubuntu, { replay: record }), /no longer reads: https:\/\/example.com\/unused/);
    });
  });

  test("execute keeps only claim evidence for --evidence-out and records even when the importer fails", async () => {
    globalThis.fetch = (async (url: string | URL) =>
      new Response(String(url).includes("ubuntu") ? ubuntuCsv : "other")) as typeof fetch;
    await withDir(async (dir) => {
      const evidence = join(dir, "evidence.json");
      const importer = custom({
        id: "distro-ubuntu",
        async import(context) {
          await context.fetchText("https://example.com/unrelated");
          return ubuntu.import(context);
        },
      });
      await execute(importer, { evidenceOut: evidence });
      const saved = JSON.parse(await readFile(evidence, "utf8")) as { responses: { url: string }[] };
      assert.deepEqual(
        saved.responses.map(({ url }) => url),
        [distroSources.ubuntu.url],
      );

      const record = join(dir, "failed.json");
      const failing = custom({
        async import(context) {
          await context.fetchText("https://example.com/a");
          throw new Error("importer broke");
        },
      });
      await assert.rejects(execute(failing, { record }), /importer broke/);
      const failed = JSON.parse(await readFile(record, "utf8")) as { responses: { url: string }[] };
      assert.equal(failed.responses[0]!.url, "https://example.com/a");
    });
  });

  test("execute supports request spacing, scan checkpoints and deferred evidence", async () => {
    let fetched = 0;
    globalThis.fetch = (async () => {
      fetched++;
      return new Response(ubuntuCsv);
    }) as typeof fetch;
    await withDir(async (dir) => {
      const spaced = await execute(ubuntu, { requestSpacingMs: 1 });
      assert.equal(spaced.rules.length, 1);

      const checkpoint = { directory: join(dir, "cp"), key: "k", cap: 5 };
      await execute(ubuntu, { checkpoint });
      await execute(ubuntu, { checkpoint });
      assert.equal(fetched, 2, "the second run reads the checkpoint, not the network");

      const evidence = join(dir, "deferred.json");
      const result = await execute(ubuntu, {
        checkpoint: { ...checkpoint, key: "deferred" },
        evidenceOut: evidence,
        deferredEvidence: true,
        requestSpacingMs: 1,
      });
      assert.equal(result.rules.length, 1);
      const saved = JSON.parse(await readFile(evidence, "utf8")) as { importer: string; responses: { url: string }[] };
      assert.equal(saved.importer, "distro-ubuntu");
      assert.deepEqual(
        saved.responses.map(({ url }) => url),
        [distroSources.ubuntu.url],
      );
    });
  });

  test("execute wraps the PyPI importers in the PyPI HTTP context and spaces non-crates rust-2 reads", async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string | URL) => {
      urls.push(String(url));
      return new Response("{}");
    }) as typeof fetch;
    for (const id of ["pypi-status", "rust-2"]) {
      const reader = custom({
        id,
        async import(context) {
          await context.fetchText("https://example.com/not-pypi");
          await context.fetchText("https://crates.io/api/v1/crates/x");
          return { rules: [], notes: [] };
        },
      });
      const drafts = await execute(reader, id === "rust-2" ? { requestSpacingMs: 1 } : {});
      assert.equal(drafts.rules.length, 0);
    }
    assert.equal(urls.length, 4);
  });

  async function capture(args: string[]) {
    const writes: string[] = [];
    mock.method(process.stdout, "write", (chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    });
    const code = await main(args);
    mock.restoreAll();
    return { code, out: writes.join("") };
  }

  test("main lists importers and explains usage errors", async () => {
    const { code, out } = await capture(["--list"]);
    assert.equal(code, 0);
    assert.match(out, /^distro-ubuntu\tcontainer\tLifecycle dates from distro-info-data Ubuntu releases$/m);

    await assert.rejects(main([]), /Usage: run <importer-id>/);
    await assert.rejects(main(["nope"]), /Unknown importer "nope"\. Known: /);
    await assert.rejects(main(["distro-ubuntu", "extra"]), /Unexpected argument "extra"/);
    await assert.rejects(main(["distro-ubuntu", "--out"]), /--out needs a value/);
  });

  test("main rejects selection options that do not belong to the chosen importer", async () => {
    const cases: [string[], RegExp][] = [
      [["distro-ubuntu", "--maven-selection", "x"], /--maven-selection is only supported by java-2/],
      [["distro-ubuntu", "--go-selection", "x"], /--go-selection is only supported by go-2/],
      [["distro-ubuntu", "--terraform-snapshots", "x"], /--terraform-snapshots is only supported by terraform-3/],
      [["distro-ubuntu", "--nuget-selection", "x"], /--nuget-selection is only supported by dotnet-2/],
      [["distro-ubuntu", "--go-closure"], /--go-closure requires --go-selection/],
      [["distro-ubuntu", "--full-packagist"], /--full-packagist is only supported by php-2/],
      [["distro-ubuntu", "--rustsec-db", "x"], /--rustsec-db is only supported by rust-2/],
      [["distro-ubuntu", "--nuget-catalog-state", "x"], /--nuget-catalog-state requires dotnet-2/],
      [["dotnet-2", "--nuget-catalog-state", "x", "--nuget-selection", "missing.json"], /ENOENT|requires dotnet-2/],
      [["distro-ubuntu", "--gate-website", "x"], /--gate-website is only supported by kubernetes-gates/],
      [["kubernetes-gates", "--gate-website", "x", "--record", "y"], /Use the Kubernetes gate recorder/],
      [["distro-ubuntu", "--scan-checkpoint", "x"], /--scan-checkpoint requires a ranked selection/],
    ];
    for (const [args, message] of cases) await assert.rejects(main(args), message, args.join(" "));
  });

  test("main replays a recording to a file or to stdout", async () => {
    globalThis.fetch = (async () => new Response(ubuntuCsv)) as typeof fetch;
    await withDir(async (dir) => {
      const record = join(dir, "rec.json");
      const out = join(dir, "drafts.json");
      const recorded = await capture(["distro-ubuntu", "--record", record, "--out", out, "--now", "2026-12-09"]);
      assert.equal(recorded.code, 0);
      assert.equal(recorded.out, "");
      const written = JSON.parse(await readFile(out, "utf8")) as { importer: string; rules: unknown[] };
      assert.equal(written.importer, "distro-ubuntu");
      assert.equal(written.rules.length, 1);

      globalThis.fetch = (async () => {
        throw new Error("network must not be used");
      }) as typeof fetch;
      const replayed = await capture(["distro-ubuntu", "--replay", record, "--source-hash", join(dir, "h")]);
      assert.deepEqual(JSON.parse(replayed.out), written);
      assert.deepEqual((await readdir(dir)).sort(), ["drafts.json", "h", "rec.json"]);
    });
  });
});
