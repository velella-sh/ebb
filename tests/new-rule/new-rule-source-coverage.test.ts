import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { EventEmitter } from "node:events";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";

import { evidenceUrl, publicAddress, readEvidence, requestArchive, safeRead } from "../../tools/new-rule-source.js";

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
          response.emit("data", body);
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
  assert.equal(await requestArchive(url), "requested (HTTP 200)");
  assert.equal(calls.at(-1), `https://web.archive.org/save/${url}`);
});
