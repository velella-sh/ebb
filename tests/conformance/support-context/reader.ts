import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const document = JSON.parse(readFileSync(join(here, "positive.json"), "utf8"));
const expected = JSON.parse(readFileSync(join(here, "expected.json"), "utf8"));
for (const field of ["schemaVersion", "query", "snapshot"]) {
  assert.deepEqual(document[field], expected[field], field);
}
assert.equal(document.layers.length, expected.layerCount);
assert.equal(document.query.context.entitlement, expected.contextEntitlement);
for (const layer of document.layers) {
  for (const field of expected.layerFields) assert.ok(field in layer, `missing layer field ${field}`);
  assert.equal(layer.status, expected.layers[layer.layer], `${layer.layer} status`);
}
const distribution = document.layers.find((layer: any) => layer.layer === "distribution");
assert.equal(distribution.fixes?.length ?? 0, expected.fixCount);
if (expected.fixCount > 0) assert.equal(distribution.fixes[0].advisory.id, expected.advisoryId);
console.log("ok support-context typescript");
