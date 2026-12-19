import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { BUNDLED_ECOSYSTEMS } from "../src/data/ecosystems.js";
import { assemble, buildRegistries, isSharded, shardLimit, writeRegistry } from "../tools/build/registry-shards.js";
import { classifyChangedPaths } from "../tools/rules/changed-rules.js";

test("single-file sources stay within the same budget as shards", () => {
  for (const name of BUNDLED_ECOSYSTEMS) {
    const path = "registry/" + name + ".json";
    if (!isSharded(path)) assert.ok(statSync(path).size <= shardLimit, path);
  }
});
function part(id: string) {
  return JSON.stringify({ schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: [{ id, ecosystem: "npm" }] });
}
test("assembly rejects mixed owners, header drift, duplicate IDs and oversized UTF-8", () => {
  const parts = new Map([
    ["01-a.json", part("first")],
    ["02-b.json", part("first")],
  ]);
  assert.throws(() => assemble("npm", parts), /duplicate/);
  assert.throws(() => assemble("php", parts), /header/);
  parts.set("02-b.json", JSON.stringify({ ...JSON.parse(part("second")), freshness: { maxReviewAgeDays: 90 } }));
  assert.throws(() => assemble("npm", parts), /header/);
  parts.set("02-b.json", "é".repeat(shardLimit / 2 + 1));
  assert.throws(() => assemble("npm", parts), /900 KiB/);
});
test("imported corrections and additions survive a fresh build in public order", (t) => {
  const root = mkdtempSync(join(tmpdir(), "ebb-shards-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "registry/shards/npm");
  mkdirSync(dir, { recursive: true });
  const path = join(root, "registry/npm.json");
  writeFileSync(join(dir, "02-b.json"), part("second"));
  writeFileSync(join(dir, "01-a.json"), part("first"));
  buildRegistries(root);
  const doc = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(doc.rules[0].id, "first");
  doc.rules[0].summary = "corrected";
  doc.rules.push({ id: "third", ecosystem: "npm" });
  writeRegistry(path, JSON.stringify(doc));
  rmSync(path);
  buildRegistries(root);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), doc);
  assert.deepEqual(classifyChangedPaths(["registry/shards/npm/02-b.json", "registry/shards/npm/01-a.json"]).files, [
    "registry/npm.json",
  ]);
});
