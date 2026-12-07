import assert from "node:assert/strict";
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
