// Copy into a clean npm consumer and run from the repository root.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const load = (path: string) => import("@velella/ebb" + path);
const { check } = await load("");
const { BUNDLED_ECOSYSTEMS } = await import(process.cwd() + "/dist/src/data/ecosystems.js");
const digest = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const { baseline, asOf } = JSON.parse(readFileSync("metrics/registry/layout.json", "utf8"));
assert.deepEqual([...BUNDLED_ECOSYSTEMS].sort(), Object.keys(baseline).sort());
for (const name of BUNDLED_ECOSYSTEMS) {
  const mod = await load("/data/" + name);
  assert.equal(mod.ecosystem, name);
  assert.equal(mod.default, mod.rules);
  assert.deepEqual(mod.data.rules, mod.rules);
  assert.equal(mod.data.ecosystem, name);
  assert.equal(mod.data.schemaVersion, "ebb.registry.v2");
  const { cases } = JSON.parse(readFileSync("cases/" + name + ".json", "utf8"));
  const verdicts = cases.map(({ purl, version }: { purl: string; version: string }) => [purl, version, check(purl, version, asOf)]);
  const { sourceBytes, ...expected } = baseline[name];
  assert.deepEqual({
    exports: Object.keys(mod),
    rules: mod.rules.length,
    orderedIds: digest(mod.rules.map((r: { id: string }) => r.id)),
    document: digest(mod.data),
    cases: cases.length,
    verdicts: digest(verdicts),
  }, expected, name);
  console.log(name, mod.rules.length, verdicts.length);
}
