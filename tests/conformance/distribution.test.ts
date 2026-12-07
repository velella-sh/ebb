import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { runConsumer, type Vector } from "../../src/conformance/consumer.js";

const fixtures = "conformance/fixtures/distribution/";
const vectors = JSON.parse(await readFile("conformance/vectors/distribution.json", "utf8")) as (Vector & {
  operation: string;
  spec: string[];
})[];

test("signed distribution vectors validate against their operation schemas", async () => {
  const ajv = new Ajv2020({ allErrors: true });
  addFormats.default(ajv);
  const validate = ajv.compile(JSON.parse(await readFile("conformance/distribution-vector.schema.json", "utf8")));
  assert.ok(validate(vectors), JSON.stringify(validate.errors));
  assert.equal(new Set(vectors.map(({ id }) => id)).size, vectors.length);
  assert.ok(vectors.filter(({ operation }) => operation === "verify-bundle").length >= 10);
  assert.ok(vectors.filter(({ operation }) => operation === "verify-signature").length >= 5);
  assert.ok(vectors.filter(({ operation }) => operation === "update").length >= 6);
  assert.ok(vectors.every(({ operation, spec }) => operation === "verify-bundle" || spec.includes("ELF-DIST-04")));
  assert.equal(validate([{ ...vectors[0], input: {} }]), false);
});

test("capture hashes preserve real signatures and the single-byte tampering", async () => {
  const manifest = JSON.parse(await readFile(fixtures + "capture.json", "utf8")) as {
    files: Record<string, { sha256: string }>;
    tampered: { file: string; source: string; offset: number; fromByte: number; toByte: number; sha256: string };
  };
  const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  for (const [file, { sha256: expected }] of Object.entries(manifest.files)) {
    assert.equal(sha256(await readFile(fixtures + file)), expected, file);
  }
  const { file, source, offset, fromByte, toByte, sha256: expected } = manifest.tampered;
  const bytes = await readFile(fixtures + source);
  assert.equal(bytes[offset], fromByte);
  bytes[offset] = toByte;
  assert.equal(sha256(bytes), expected);
  assert.deepEqual(await readFile(fixtures + file), bytes);

  const npm = JSON.parse(await readFile(fixtures + "velella-ebb-0.2.1.tgz.sigstore.json", "utf8")) as {
    verificationMaterial: { certificate: { rawBytes: string } };
  };
  const cert = new X509Certificate(Buffer.from(npm.verificationMaterial.certificate.rawBytes, "base64"));
  assert.match(cert.subjectAltName ?? "", /\/\.github\/workflows\/release\.yml@refs\/tags\/v0\.2\.1$/u);
});

test("all signed distribution vectors pass the offline JavaScript decision adapter", async () => {
  const networkGuard = "data:text/javascript,globalThis.fetch=()=>{throw Error('offline test')}";
  const results = await runConsumer(
    [process.execPath, "--import", networkGuard, "--experimental-strip-types", "conformance/adapters/ebb-js.ts"],
    vectors,
    { profiles: ["signed-distribution"] },
  );
  assert.deepEqual(
    results.filter(({ status }) => status !== "pass"),
    [],
  );
  assert.equal(results.length, vectors.length);
});
