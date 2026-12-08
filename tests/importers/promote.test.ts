import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { validateRegistryV2 } from "../../src/registry.js";
import { gateVersion } from "../../tools/rule-checks/gates.js";
import { passingPromotionTrail, promoteDrafts } from "../../tools/importers/promote.js";

test("promotion preserves editorial fields, records gates, and drops only the failed candidate", async () => {
  const full = validateRegistryV2(await readFile("registry/go.json", "utf8"));
  const current = structuredClone(
    full.rules.find(({ id }) => id === "go.module.github.com.azure.go.autorest.autorest.azure.cli.deprecated")!,
  );
  assert.equal(current.provenance.reviewer, gateVersion);
  current.provenance.importer = "go-2";
  current.migration = {
    constraints: ["Preserve the handwritten constraint."],
    steps: [{ id: "migrate", title: "Migrate", instructions: "Update the module.", targets: "all" }],
    verification: [{ command: "go test ./...", purpose: "Verify module consumers." }],
  };
  const registry = { ...full, rules: full.rules.map((rule) => (rule.id === current.id ? current : rule)) };
  const good = structuredClone(current);
  delete good.migration;
  good.title = "Deprecated Azure Go CLI module";
  good.sources = good.sources.map(({ archiveUrl: _archiveUrl, archivedAt: _archivedAt, ...source }) => source);
  const bad = { ...good, id: "go.module.example.invalid.deprecated", purl: "pkg:golang/example.invalid/module" };
  const drafts = { importer: "go-2", ecosystem: "go", observedAt: "2026-12-08", rules: [bad, good], notes: [] };

  const result = await promoteDrafts(".", registry, drafts, [bad.id, good.id], "2026-12-08", []);
  assert.deepEqual(result.promoted, [good.id], JSON.stringify(result.failed));
  assert.ok(result.failed[bad.id]?.["claim-on-source"]);
  const promoted = result.registry.rules.find(({ id }) => id === good.id);
  assert.ok(promoted);
  assert.equal(promoted.title, good.title);
  assert.deepEqual(promoted.migration, current.migration);
  assert.equal(promoted.sources[0]?.archiveUrl, current.sources[0]?.archiveUrl);
  assert.ok(passingPromotionTrail(promoted));
  assert.equal(promoted.confidence, "confirmed");
  assert.equal(current.title !== good.title, true);
});

test("historical acknowledgements are immutable", async () => {
  const { createHash } = await import("node:crypto");
  const history = await readFile("tools/importers/acknowledged.json");
  assert.equal(
    createHash("sha256").update(history).digest("hex"),
    "25cae30a9ca68794e9af417d85fb03bf2da8809020ffb9419d471a8d77940e6a",
  );
});
