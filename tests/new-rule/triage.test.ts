import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { test } from "node:test";
import { triageProduct } from "../../tools/contrib/new-product-triage.js";
import {
  evidenceUrl,
  publicAddress,
  readEvidence,
  requestArchive,
  safeRead,
} from "../../tools/contrib/new-rule-source.js";
import dns from "node:dns/promises";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";

const form = (url: string) =>
  `### Package URL (purl)\n\npkg:generic/nodejs\n\n### Authoritative Evidence URL\n\n${url}\n`;
const source = form("https://nodejs.org/about");
const unreachable = async () => {
  throw new Error("Timed out");
};

test("triage distinguishes explicit lifecycle dates, policy-only, and unreachable evidence", async () => {
  const dated = await triageProduct(source, async () => "<p>End of support: <b>April 30, 2026</b>.</p>");
  assert.equal(dated.dated, true);
  assert.match(dated.comment, /April 30, 2026/);
  assert.match(dated.comment, /pkg:generic\/nodejs/);
  assert.match(dated.comment, /npm run new-rule/);

  const policy = await triageProduct(source, async () => "<p>Our end-of-life policy is five years of support.</p>");
  assert.equal(policy.dated, false);
  assert.match(policy.comment, /policy wording/);

  const unavailable = await triageProduct(source, unreachable);
  assert.equal(unavailable.dated, false);
  assert.match(unavailable.comment, /could not be read/);
});

test("the EOL table column beats unrelated dates in the same row", async () => {
  const result = await triageProduct(
    source,
    async () =>
      "<table><tr><th>First release</th><th>End of life</th></tr>" +
      "<tr><td>2020-10-05</td><td>2025-10-31</td></tr></table>",
  );
  assert.equal(result.dated, true);
  assert.match(result.comment, /2025-10-31/);
  assert.doesNotMatch(result.comment, /2020-10-05/);
});

test("the public evidence boundary rejects private addresses and credentialed endpoints", async () => {
  const privateUrl = await triageProduct(form("https://localhost/data"), () => assert.fail("No network permitted"));
  assert.equal(privateUrl.dated, false);
  assert.match(privateUrl.comment, /public HTTPS/);
  assert.throws(() => evidenceUrl("https://user:secret@nodejs.org/"), /public HTTPS/);
  assert.equal(publicAddress("127.0.0.1"), false);
  assert.equal(publicAddress("169.254.169.254"), false);
  assert.equal(publicAddress("::1"), false);
  assert.equal(publicAddress("8.8.8.8"), true);
});

test("evidenceUrl drops the fragment and rejects non-public sources", () => {
  assert.equal(evidenceUrl("https://vendor.example.org/eol#section").href, "https://vendor.example.org/eol");
  for (const bad of [
    "http://vendor.example.org/",
    "https://vendor.example.org:8443/",
    "https://user:pw@vendor.example.org/",
    "https://localhost/",
    "https://10.0.0.1/",
    "https://printer.local/",
  ])
    assert.throws(() => evidenceUrl(bad), /public HTTPS source/, bad);
});

test("publicAddress refuses reserved and non-IPv4 addresses", () => {
  assert.equal(publicAddress("8.8.8.8"), true);
  for (const address of ["10.1.2.3", "127.0.0.1", "169.254.1.1", "224.0.0.1", "::1", "example"])
    assert.equal(publicAddress(address), false, address);
});

test("reading and archiving validate the URL before any request", async () => {
  await assert.rejects(readEvidence("http://vendor.example.org/"), /public HTTPS source/);
  await assert.rejects(requestArchive("https://localhost/"), /public HTTPS source/);
  assert.match(await requestArchive("https://vendor.example.org/page?x=1"), /^skip/);
});

test("safeRead turns failures into undefined", async () => {
  assert.equal(await safeRead("u", async () => "text"), "text");
  assert.equal(
    await safeRead("u", async () => {
      throw new Error("down");
    }),
    undefined,
  );
});

test("evidence reads follow redirects and report HTTP status and size limits", async (t) => {
  const url = "https://vendor.example.org/policy";
  const calls: string[] = [];
  t.mock.method(dns, "lookup", async () => ({ address: "8.8.8.8", family: 4 }));
  t.mock.method(
    https,
    "request",
    (location: URL, options: https.RequestOptions, respond: (response: unknown) => void) => {
      calls.push(location.href);
      const req = new EventEmitter();
      return Object.assign(req, {
        end() {
          assert.equal(options.family, 4);
          assert.equal(options.agent, false);
          const response = new EventEmitter();
          const path = location.pathname;
          const redirect = path === "/policy" || path === "/loop";
          const statusCode = redirect ? 302 : path === "/missing" ? 404 : 200;
          respond(
            Object.assign(response, {
              statusCode,
              headers: redirect ? { location: path === "/loop" ? "/loop" : "/eol" } : {},
              destroy: (error: Error) => response.emit("error", error),
            }),
          );
          const body = path === "/large" ? Buffer.alloc(1024 * 1024 + 1) : Buffer.from("release schedule");
          response.emit(
            "data",
            path === "/gzip" ? gzipSync(body) : path === "/expanded" ? gzipSync(Buffer.alloc(1024 * 1024 + 1)) : body,
          );
          response.emit("end");
        },
      });
    },
  );
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });

  assert.equal(await readEvidence(url), "release schedule");
  assert.deepEqual(calls, [url, "https://vendor.example.org/eol"]);
  await assert.rejects(readEvidence("https://vendor.example.org/missing"), /HTTP 404/u);
  await assert.rejects(readEvidence("https://vendor.example.org/loop"), /redirect limit/u);
  await assert.rejects(readEvidence("https://vendor.example.org/large"), /1 MiB inspection limit/u);
  assert.equal(await readEvidence("https://vendor.example.org/gzip"), "release schedule");
  await assert.rejects(readEvidence("https://vendor.example.org/expanded"), { code: "ERR_BUFFER_TOO_LARGE" });
  assert.equal(await requestArchive(url), "requested (HTTP 200)");
  assert.equal(calls.at(-1), `https://web.archive.org/save/${url}`);
});

test("incomplete issue events produce a follow-up without marking evidence as dated", async (t) => {
  const { toolWorkspace } = await import("../tool-workspace.js");
  const { write, read, env, run } = toolWorkspace(t);
  env.GITHUB_EVENT_PATH = "event.json";
  env.GITHUB_OUTPUT = "output";
  write("event.json", JSON.stringify({ issue: { body: form("invalid") } }));
  const result = run("contrib/new-product-triage");
  assert.equal(result.status, 0, result.stderr);
  assert.match(read("new-product-triage.md"), /Add an authoritative public HTTPS vendor URL/);
  assert.equal(read("output"), "dated=false\n");
});
