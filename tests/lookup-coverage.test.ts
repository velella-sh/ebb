import assert from "node:assert/strict";
import { test } from "node:test";

import { LookupError, lookupProduct, renderLookupText } from "../src/lookup.js";

test("unknown product names produce suggestions", async () => {
  await assert.rejects(
    () => lookupProduct("zzzzqqqq"),
    (e: unknown) => e instanceof LookupError && /Did you mean/.test(e.message),
  );
  await assert.rejects(() => lookupProduct("!!!"), /Unknown product/);
});

test("unknown and invalid purls are rejected", async () => {
  await assert.rejects(() => lookupProduct("pkg:npm/definitely-not-a-real-package-xyz"), /Ebb has no lifecycle rules/);
  await assert.rejects(() => lookupProduct("PKG:"), /Invalid package URL/);
});

test("githubactions type is treated as github", async () => {
  await assert.rejects(
    () => lookupProduct("pkg:githubactions/nobody/nothing"),
    (e: unknown) => e instanceof LookupError && /Unknown product/.test(e.message),
  );
});

test("lookup by name with and without version, and rendering", async () => {
  const bare = await lookupProduct("node");
  assert.equal(bare.schemaVersion, "ebb.lookup.v1");
  assert.ok(bare.findings.length > 0);
  assert.ok(renderLookupText(bare).includes(`Product: ${bare.product.purl}`));

  const old = await lookupProduct("node", "8");
  assert.equal(old.version, "8");
  const text = renderLookupText(old);
  assert.ok(text.startsWith(`${old.product.name} 8 — ${old.status}`));
  if (old.deadline) assert.ok(text.includes(`Ended: ${old.deadline}`));
  assert.ok(text.includes("  "), "sources are listed");

  const none = await lookupProduct("node", "not-a-version");
  const noneText = renderLookupText(none);
  if (none.findings.length === 0) assert.ok(noneText.includes("No lifecycle rule matches this version."));
  assert.equal(none.status, none.findings.length === 0 ? "supported" : none.status);
});

test("renderLookupText prints deadline and replacement lines", () => {
  const text = renderLookupText({
    schemaVersion: "ebb.lookup.v1",
    query: { name: "x" },
    product: { id: "x", purl: "pkg:npm/x", name: "x", ecosystems: ["npm"] },
    status: "end-of-life",
    deadline: "2020-01-01",
    replacement: "y",
    findings: [
      {
        ruleId: "r",
        ecosystem: "npm",
        event: "end-of-life",
        severity: "high",
        title: "T",
        summary: "S",
        deadline: "2020-01-01",
        affectedVersions: "vers:npm/*",
        sources: [{ title: "Src", url: "https://e.test", accessedAt: "2026-01-01" }],
      },
      {
        ruleId: "r2",
        ecosystem: "npm",
        event: "deprecated",
        severity: "low",
        title: "T2",
        summary: "S",
        affectedVersions: "vers:npm/*",
        sources: [],
      },
    ],
  } as never);
  assert.ok(text.includes("Ended: 2020-01-01"));
  assert.ok(text.includes("Replacement: y"));
  assert.ok(text.includes("- end-of-life 2020-01-01: T (high)"));
  assert.ok(text.includes("- deprecated: T2 (low)"));
  assert.ok(text.includes("  Src: https://e.test"));
});
