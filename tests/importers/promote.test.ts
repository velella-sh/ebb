import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { validateRegistryV2 } from "../../src/registry.js";
import { gateVersion } from "../../tools/rule-checks/gates.js";
import { passingPromotionTrail, promoteDrafts, renderPromotion } from "../../tools/importers/promote.js";

test("promotion preserves editorial fields, records gates, and drops only the failed candidate", async () => {
  const full = validateRegistryV2(await readFile("registry/go.json", "utf8"));
  const current = structuredClone(
    full.rules.find(({ id }) => id === "go.module.github.com.azure.go.autorest.autorest.azure.cli.deprecated")!,
  );
  assert.match(current.provenance.reviewer, /^ebb-gates@\d+$/u);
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
  assert.equal(promoted.provenance.reviewer, gateVersion);
  assert.equal(promoted.title, good.title);
  assert.deepEqual(promoted.migration, current.migration);
  assert.equal(promoted.sources[0]?.archiveUrl, current.sources[0]?.archiveUrl);
  assert.ok(passingPromotionTrail(promoted));
  assert.equal(promoted.confidence, "confirmed");
  assert.equal(current.title !== good.title, true);

  const neighbor = full.rules.find(({ id }) => id !== good.id)!;
  const compact = JSON.stringify(neighbor);
  const original = `{"rules":[${compact},${JSON.stringify(current)}]}`;
  const added = { ...promoted, id: "go.module.example.added.deprecated" };
  const rendered = renderPromotion(original, { ...registry, rules: [neighbor, promoted, added] }, [
    promoted.id,
    added.id,
  ]);
  assert.ok(rendered.startsWith(`{"rules":[${compact},`));
  assert.deepEqual(JSON.parse(rendered).rules, [neighbor, promoted, added]);
});

test("historical acknowledgements are immutable", async () => {
  const { createHash } = await import("node:crypto");
  const history = await readFile("tools/importers/acknowledged.json");
  assert.equal(
    createHash("sha256").update(history).digest("hex"),
    "25cae30a9ca68794e9af417d85fb03bf2da8809020ffb9419d471a8d77940e6a",
  );
});

test("the importer safety command processes an observation and records its decision", async () => {
  const state = await mkdtemp(join(tmpdir(), "ebb-importer-safety-"));
  try {
    await Promise.all([
      writeFile(join(state, "quarantine.json"), '{"version":1,"lastRun":0,"events":[]}'),
      writeFile(join(state, "switches.json"), "{}"),
      writeFile(join(state, "generation-status"), "failure"),
    ]);
    execFileSync(process.execPath, ["dist/tools/safety/importer.js", "go-2", state, "1", "1"], { timeout: 10000 });
    assert.equal(await readFile(join(state, "decision"), "utf8"), "hold");
  } finally {
    await rm(state, { recursive: true, force: true });
  }
});
