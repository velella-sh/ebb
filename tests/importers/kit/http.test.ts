import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { httpTransport, liveContext, type ResponseReceipt } from "../../../tools/importers/kit/http.js";

const url = "https://registry.example/document";

test("HTTP receipts include 429 and 304; revalidation returns the original body", async () => {
  const waits: number[] = [];
  const receipts: ResponseReceipt[] = [];
  const requests: Headers[] = [];
  const modified = "Wed, 16 Dec 2026 00:00:00 GMT";
  const responses = [
    new Response("slow down", { status: 429, headers: { "retry-after": "2" } }),
    new Response("original\n", { headers: { etag: '"one"', "last-modified": modified } }),
    new Response(null, { status: 304 }),
  ];
  const transport = httpTransport({
    request: async (_url, init) => {
      requests.push(new Headers(init?.headers));
      return responses.shift()!;
    },
    wait: async (ms) => void waits.push(ms),
    record: (receipt) => receipts.push(receipt),
    cap: 3,
  });
  const context = liveContext(new Date(), undefined, undefined, transport);
  assert.equal(await context.fetchText(url), "original\n");
  assert.equal(await context.fetchText(url), "original\n");
  assert.equal(requests[2]!.get("if-none-match"), '"one"');
  assert.equal(requests[2]!.get("if-modified-since"), modified);
  assert.ok(waits[0]! >= 1_500);
  assert.deepEqual(receipts, [
    { url, status: 429, sha256: createHash("sha256").update("slow down").digest("hex") },
    { url, status: 200, sha256: createHash("sha256").update("original\n").digest("hex") },
    { url, status: 304, sha256: createHash("sha256").update("").digest("hex") },
  ]);
  await assert.rejects(context.fetchText(url), /request cap \(3\)/);
  assert.equal(requests.length, 3);
});
