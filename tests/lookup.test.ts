import assert from "node:assert/strict";
import { test } from "node:test";
import { lookupProduct, LookupError, renderLookupText } from "../src/lookup.js";

test("lookup resolves a product purl with a mixed-case qualifier key", async () => {
  const canonical = await lookupProduct("pkg:npm/request", "2.88.2");
  const mixed = await lookupProduct("pkg:npm/request?Arch=x64", "2.88.2");

  assert.equal(mixed.product.purl, canonical.product.purl);
  assert.equal(mixed.product.id, canonical.product.id);
  assert.equal(mixed.status, canonical.status);
  assert.ok(mixed.findings.length > 0, "expected lifecycle findings for request@2.88.2");
});

test("lookup rejects a purl that is not a package URL", async () => {
  await assert.rejects(() => lookupProduct("pkg:"), /Invalid package URL/);
});

test("a fixture rule with two replacements loads with both, in order", async () => {
  const { validateRegistryV2 } = await import("../src/registry.js");
  const raw = {
    schemaVersion: "ebb.registry.v2",
    ecosystem: "npm",
    rules: [
      {
        id: "npm.package.fixture.deprecated",
        ecosystem: "npm",
        purl: "pkg:npm/fixture",
        vers: "vers:npm/*",
        event: "deprecated",
        title: "Fixture is deprecated",
        summary: "Use one of the two alternatives.",
        severity: "medium",
        replacement: "alt-one or alt-two",
        replacements: [
          {
            purl: "pkg:npm/alt-one",
            name: "alt-one",
            kind: "alternative",
            note: "First option",
          },
          {
            purl: "pkg:npm/alt-two",
            name: "alt-two",
            kind: "alternative",
            note: "Second option",
          },
        ],
        sources: [
          {
            title: "Deprecation Notice",
            url: "https://example.com/fixture-notice",
            accessedAt: "2026-11-01",
          },
        ],
        provenance: {
          observedAt: "2026-11-01",
          reviewedAt: "2026-11-02",
          reviewer: "arminazimi",
          method: "manual",
        },
      },
      {
        id: "npm.package.no-replacements.deprecated",
        ecosystem: "npm",
        purl: "pkg:npm/no-replacements",
        vers: "vers:npm/*",
        event: "deprecated",
        title: "No replacements rule",
        summary: "No replacements defined.",
        severity: "low",
        sources: [
          {
            title: "Notice",
            url: "https://example.com/no-rep-notice",
            accessedAt: "2026-11-01",
          },
        ],
        provenance: {
          observedAt: "2026-11-01",
          reviewedAt: "2026-11-02",
          reviewer: "arminazimi",
          method: "manual",
        },
      },
    ],
  };

  const loaded = validateRegistryV2(raw);
  assert.equal(loaded.rules.length, 2);

  const [withReplacements, withoutReplacements] = loaded.rules;
  assert.equal(withReplacements?.replacements?.length, 2);
  assert.equal(withReplacements?.replacements?.[0]?.purl, "pkg:npm/alt-one");
  assert.equal(withReplacements?.replacements?.[0]?.name, "alt-one");
  assert.equal(withReplacements?.replacements?.[0]?.kind, "alternative");
  assert.equal(withReplacements?.replacements?.[0]?.note, "First option");
  assert.equal(withReplacements?.replacements?.[1]?.purl, "pkg:npm/alt-two");
  assert.equal(withReplacements?.replacements?.[1]?.name, "alt-two");

  // Rule without replacements has undefined replacements property
  assert.equal(withoutReplacements?.replacements, undefined);
});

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
