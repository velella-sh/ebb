import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { verifyDataBundle } from "../../src/verify.js";

const vectorsPath = "conformance/vectors/incremental-data-updates.json";

test("the standalone incremental-data-updates validator accepts positive and rejects negative vectors", () => {
  const output = execFileSync(process.execPath, ["dist/tools/conformance/incremental-data-updates.js"], {
    encoding: "utf8",
  });
  assert.match(output, /validated 11 incremental data update vectors/u);
  const vectors = JSON.parse(readFileSync(vectorsPath, "utf8")) as Array<{
    id: string;
    spec: string[];
    category: string;
    input: { delta: Record<string, unknown>; baseBase64: string; signatureBase64: string };
    expected: { valid: boolean };
  }>;
  assert.deepEqual([...new Set(vectors.flatMap((vector) => vector.spec))].sort(), [
    "ELF-INCR-01",
    "ELF-INCR-02",
    "ELF-INCR-03",
    "ELF-INCR-04",
  ]);
  assert.ok(vectors.some((vector) => vector.category === "positive" && vector.expected.valid));
  assert.ok(vectors.some((vector) => vector.category === "negative" && !vector.expected.valid));
  assert.ok(vectors.some((vector) => vector.category === "uncertain"));
});

test("the frozen delta payload keeps language-neutral shared fields for supported readers", () => {
  const vectors = JSON.parse(readFileSync(vectorsPath, "utf8")) as Array<Record<string, unknown>>;
  for (const vector of vectors) {
    assert.deepEqual(Object.keys(vector).sort(), ["category", "description", "expected", "id", "input", "spec"]);
    const input = vector.input as Record<string, unknown>;
    assert.deepEqual(Object.keys(input).sort(), ["baseBase64", "delta", "signatureBase64"]);
    const delta = input.delta as { manifest: Record<string, unknown>; operations: Array<Record<string, unknown>> };
    assert.deepEqual(Object.keys(delta).sort(), ["manifest", "operations"]);
    assert.deepEqual(Object.keys(delta.manifest).sort(), [
      "base",
      "copyBytes",
      "insertBytes",
      "operationCount",
      "schemaVersion",
      "target",
    ]);
    for (const operation of delta.operations) {
      assert.ok(["copy", "insert"].includes(String(operation.op)));
      assert.ok(Object.values(operation).every((value) => ["string", "number"].includes(typeof value)));
    }
  }
});

test("existing full signed bundles remain readable beside the additive delta contract", () => {
  const bytes = readFileSync("tests/fixtures/published-bundles/ebb-data-2026.12.04.json.gz");
  const signature = readFileSync("tests/fixtures/published-bundles/ebb-data-2026.12.04.json.sigstore.json", "utf8");
  const verified = verifyDataBundle(bytes, signature, { ebbVersion: "0.2.10" });
  assert.equal(verified.bundle.manifest.schemaVersion, "ebb.data-bundle.v2");
  assert.equal(verified.bundle.manifest.version, "2026.12.04");
});
