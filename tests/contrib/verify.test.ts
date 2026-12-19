import assert from "node:assert/strict";
import { test } from "node:test";
import { indexedRule, refresh } from "../../tools/contrib/verify.js";
import { registryClaim } from "../../tools/rule-checks/machine/claim.js";
import type { GateEvidence } from "../../tools/rule-checks/machine/recording.js";
import type { RegistryV2Rule } from "../../src/registry.js";
test("rebuild flag pointers from fresh bytes, even when recorded evidence would pass", async () => {
  const url = "https://proxy.golang.org/example.com/legacy/@v/v1.0.0.mod";
  const archiveUrl = "https://web.archive.org/web/20261001010203/" + url;
  const rule = {
    id: "legacy",
    purl: "pkg:golang/example.com/legacy",
    vers: "vers:golang/*",
    event: "deprecated",
    sources: [{ url, archiveUrl }],
  } as RegistryV2Rule;
  const evidence: GateEvidence = {
    claims: {},
    captures: [url, archiveUrl].map((url) => ({ url, body: "", at: "", sha256: "" })),
  };
  for (const flag of [true, false]) {
    const requests: string[] = [];
    await refresh([rule], evidence, "2026-12-01", async (u) => {
      requests.push(u);
      return (flag ? "// Deprecated: use another module.\n" : "") + "module example.com/legacy\n";
    });
    assert.deepEqual(requests, [url, archiveUrl]);
    assert.equal(
      !!registryClaim(rule, evidence.claims.legacy!, new Map(evidence.captures.map((c) => [c.url, c]))).location,
      flag,
    );
  }
  await assert.rejects(refresh([rule], { claims: {}, captures: [] }, "2026-12-01"), /needs review/);
});

test("live replay uses the indexed object only for an unambiguous exact match", () => {
  const rule = { id: "example", event: "deprecated" } as RegistryV2Rule;
  assert.equal(indexedRule([rule], { ...rule }), rule);
  assert.throws(() => indexedRule([rule, rule], rule), /mismatch/);
  assert.throws(() => indexedRule([rule], { ...rule, title: "changed" }), /mismatch/);
});

test("live evidence replay rejects unavailable responses and reads a streamed source once", async (t) => {
  const url = "https://example.org/release";
  const rule = { id: "sample", purl: "pkg:npm/sample", sources: [{ url }] } as RegistryV2Rule;
  const evidence: GateEvidence = { claims: {}, captures: [{ url, at: "", body: "", sha256: "" }] };
  const request = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await assert.rejects(refresh([rule], evidence, "2026-12-01"), /Evidence unavailable/);
  request.mock.mockImplementation(async () => new Response("release"));
  await refresh([rule, rule], evidence, "2026-12-01");
  assert.equal(request.mock.callCount(), 2);
  assert.equal(evidence.captures[0]?.body, "release");
});

test("unreviewed or insecure evidence fails before any download", async () => {
  const known = "http://example.org/legacy";
  const evidence: GateEvidence = { claims: {}, captures: [{ url: known, at: "", body: "", sha256: "" }] };
  for (const url of [known, "https://example.org/unknown"]) {
    const rule = { id: "legacy", sources: [{ url }] } as RegistryV2Rule;
    await assert.rejects(
      refresh([rule], evidence, "2026-12-01", async () => assert.fail("unexpected fetch")),
      /Source needs review/,
    );
  }
});
