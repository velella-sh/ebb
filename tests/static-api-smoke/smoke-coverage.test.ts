import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";

import { generateStaticApi } from "../../tools/static-api/generate.js";
import { runSmokeTest } from "../../tools/static-api/smoke.js";

const base = "https://velella.sh/ebb/api/v1";
const compatBody = Buffer.from('{"product":"nodejs"}');
const compatSha = createHash("sha256").update(compatBody).digest("hex");

let outDir = "";

before(async () => {
  outDir = await mkdtemp(join(tmpdir(), "ebb-smoke-cov-"));
  await generateStaticApi({ outDir, createdAt: "2026-11-12T00:00:00.000Z" });
});

after(async () => {
  await rm(outDir, { recursive: true, force: true });
});

type Handler = (url: string) => Response | undefined | Promise<Response | undefined>;

/** Serves the generated API from disk; an override may answer first. */
function serve(override: Handler = () => undefined): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    const custom = await override(url);
    if (custom) return custom;
    if (url.startsWith("https://velella.sh/ebb/api/eol-compat/v1/")) {
      const name = new URL(url).pathname.split("/").pop() ?? "";
      return name.startsWith("ebb-unknown")
        ? new Response("{}", { status: 404, statusText: "Not Found" })
        : new Response(compatBody);
    }
    const path = url.slice(base.length + 1);
    try {
      const bytes = await readFile(join(outDir, path));
      return new Response(bytes, {
        headers: { "Content-Type": path.endsWith(".svg") ? "image/svg+xml" : "application/json" },
      });
    } catch {
      return new Response("missing", { status: 404, statusText: "Not Found" });
    }
  }) as typeof fetch;
}

const run = (fetchFn: typeof fetch, extra: { eolCompatSha256?: string; baseUrl?: string } = {}) =>
  runSmokeTest({ baseUrl: extra.baseUrl ?? base, fetch: fetchFn, ...extra });

const only = (suffix: string, response: Response | (() => Response)): Handler => {
  return (url) => (url.endsWith(suffix) ? (typeof response === "function" ? response() : response) : undefined);
};

test("the generated static API passes the smoke test, with trailing slashes and the compat digest", async () => {
  await run(serve());
  await run(serve(), { baseUrl: `${base}///` });
  await run(serve(), { eolCompatSha256: compatSha });
});

test("a missing global fetch is reported", async () => {
  const original = globalThis.fetch;
  (globalThis as { fetch: unknown }).fetch = undefined;
  try {
    await assert.rejects(() => runSmokeTest({ baseUrl: base }), /No global fetch available/u);
  } finally {
    globalThis.fetch = original;
  }
});

test("network errors, HTTP errors, invalid JSON and schema violations name the failing URL", async () => {
  await assert.rejects(
    () =>
      run(
        serve((url) => {
          if (url.endsWith("/meta.json")) throw new Error("socket hang up");
          return undefined;
        }),
      ),
    /network error requesting .*meta\.json: socket hang up/u,
  );
  await assert.rejects(
    () => run(serve(only("/index.json", new Response("no", { status: 503, statusText: "Unavailable" })))),
    /index\.json returned HTTP 503 Unavailable/u,
  );
  await assert.rejects(
    () => run(serve(only("/meta.json", new Response("{not json")))),
    /meta\.json returned invalid JSON/u,
  );
  await assert.rejects(
    () => run(serve(only("/meta.json", new Response('{"schemaVersion":"nope"}')))),
    /schema validation failed for .*meta\.json/u,
  );
});

type Components = Record<string, Record<string, unknown>>;

async function indexWith(mutate: (components: Components) => void): Promise<Handler> {
  const index = JSON.parse(await readFile(join(outDir, "index.json"), "utf8")) as { components: Components };
  mutate(index.components);
  return only("/index.json", new Response(JSON.stringify(index)));
}

test("indexed cards must exist, be SVG and match their recorded bytes", async () => {
  await assert.rejects(
    async () => run(serve(await indexWith((c) => delete c["pkg:github/nodejs/node"]?.card))),
    /missing card for pkg:github\/nodejs\/node/u,
  );
  await assert.rejects(
    () => run(serve(only("/cards/github/nodejs/node.svg", new Response("x", { status: 500 })))),
    /node\.svg returned HTTP 500/u,
  );
  await assert.rejects(
    () =>
      run(
        serve(only("/cards/github/nodejs/node.svg", new Response("x", { headers: { "Content-Type": "text/plain" } }))),
      ),
    /node\.svg did not return SVG/u,
  );
});

test("indexed CLE and OpenEoX artifacts must exist, hash correctly and carry the expected data", async () => {
  await assert.rejects(
    async () => run(serve(await indexWith((c) => delete c["pkg:generic/php"]?.cle))),
    /missing cle for pkg:generic\/php/u,
  );
  await assert.rejects(
    async () => run(serve(await indexWith((c) => delete c["pkg:github/nodejs/node"]?.openeox))),
    /missing openeox for pkg:github\/nodejs\/node/u,
  );
  const index = JSON.parse(await readFile(join(outDir, "index.json"), "utf8")) as {
    components: Record<string, { cle: { path: string }; openeox: { path: string } }>;
  };
  const clePath = index.components["pkg:generic/php"]!.cle.path;
  const eoxPath = index.components["pkg:github/nodejs/node"]!.openeox.path;
  await assert.rejects(() => run(serve(only(clePath, new Response("x", { status: 404 })))), /returned HTTP 404/u);
  await assert.rejects(() => run(serve(only(eoxPath, new Response("tampered")))), /does not match the indexed hash/u);
  const replaced = async (
    path: string,
    mutate: (doc: Record<string, unknown>) => void,
    type: "cle" | "openeox",
    purl: string,
  ) => {
    const doc = JSON.parse(await readFile(join(outDir, path), "utf8")) as Record<string, unknown>;
    mutate(doc);
    const body = JSON.stringify(doc);
    const handler = await indexWith((c) => {
      (c[purl]![type] as { sha256: string }).sha256 = createHash("sha256").update(body).digest("hex");
    });
    return serve((url) => (url.endsWith(path) ? new Response(body) : handler(url)));
  };
  await assert.rejects(
    async () => run(await replaced(eoxPath, (d) => (d.experimental = false), "openeox", "pkg:github/nodejs/node")),
    /does not contain expected openeox data/u,
  );
  await assert.rejects(
    async () => run(await replaced(clePath, (d) => (d.identifier = "pkg:generic/other"), "cle", "pkg:generic/php")),
    /does not contain expected cle data/u,
  );
});

test("the Renovate feed must respond, parse and list releases", async () => {
  const feed = (response: Response | Error) =>
    serve((url) => {
      if (!url.includes("/renovate/generic/nodejs.json")) return undefined;
      if (response instanceof Error) throw response;
      return response;
    });
  await assert.rejects(() => run(feed(new Error("offline"))), /network error requesting .*renovate.*offline/u);
  await assert.rejects(
    () => run(feed(new Response("no", { status: 502, statusText: "Bad Gateway" }))),
    /returned HTTP 502 Bad Gateway/u,
  );
  await assert.rejects(() => run(feed(new Response("{oops"))), /renovate.*returned invalid JSON/u);
  await assert.rejects(() => run(feed(new Response('{"releases":[]}'))), /missing releases array/u);
});

test("the compatibility deployment must match the built digest, answer each path and 404 unknown products", async () => {
  await assert.rejects(
    () => run(serve(), { eolCompatSha256: "ABC" }),
    /missing or invalid built compatibility response digest/u,
  );
  await assert.rejects(
    () => run(serve(only("/products/nodejs.json", new Response("x", { status: 500 }))), { eolCompatSha256: compatSha }),
    /products\/nodejs\.json returned HTTP 500/u,
  );
  await assert.rejects(
    () => run(serve(only("/products/nodejs", new Response("other"))), { eolCompatSha256: compatSha }),
    /does not match the built compatibility response/u,
  );
  await assert.rejects(
    () =>
      run(
        serve((url) => (url.includes("ebb-unknown") ? new Response("{}") : undefined)),
        {
          eolCompatSha256: compatSha,
        },
      ),
    /did not return HTTP 404/u,
  );
});

test("the CLI exits 1 and prints the failure when the endpoint is unreachable", () => {
  const preload = `data:text/javascript,globalThis.fetch=async()=>{throw new Error("offline")}`;
  const result = spawnSync(
    process.execPath,
    ["--import", preload, resolve("dist/tools/static-api/smoke.js"), "https://example.invalid/api"],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Starting smoke test against https:\/\/example\.invalid\/api/u);
  assert.match(result.stderr, /network error requesting .*meta\.json: offline/u);
});
