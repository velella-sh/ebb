// Standalone validator and vector generator for ebb.data-delta.v1. It imports nothing from Ebb.
// Run without arguments to validate the committed vectors; pass --write to regenerate them.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

type Json = Record<string, any>;

const VECTORS = "conformance/vectors/incremental-data-updates.json";
const SHA = /^[a-f0-9]{64}$/;
const VERSION = /^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?(?:-[a-zA-Z0-9.]+)?$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const MAX_OPS = 100000;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_MEMORY = 32 * 1024 * 1024;

class Invalid extends Error {}
function fail(reason: string): never {
  throw new Invalid(reason);
}

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const hasKeys = (value: unknown, keys: string[]): value is Json =>
  isObject(value) && Object.keys(value).sort().join() === [...keys].sort().join();
const matches = (value: unknown, pattern: RegExp) => typeof value === "string" && pattern.test(value);

function integer(value: unknown, minimum: number, name: string) {
  if (!Number.isInteger(value) || (value as number) < minimum) fail(`invalid ${name}`);
}

function identity(item: unknown, label: string, target = false) {
  const keys = ["version", "sequence", "createdAt", "contentDigest", "bytes", "sha256"];
  if (target) keys.push("minimumEbbVersion", "signature");
  if (!hasKeys(item, keys)) fail(`invalid ${label} identity`);
  if (!matches(item.version, VERSION)) fail(`invalid ${label} version`);
  integer(item.sequence, 1, `${label} sequence`);
  if (!matches(item.createdAt, UTC)) fail(`invalid ${label} createdAt`);
  if (!matches(item.contentDigest, DIGEST)) fail(`invalid ${label} contentDigest`);
  integer(item.bytes, 0, `${label} bytes`);
  if (item.bytes > MAX_BYTES) fail(`${label} bytes exceed limit`);
  if (!matches(item.sha256, SHA)) fail(`invalid ${label} sha256`);
  if (!target) return;
  if (!matches(item.minimumEbbVersion, SEMVER)) fail("invalid minimumEbbVersion");
  const signature = item.signature;
  if (!hasKeys(signature, ["name", "sha256"])) fail("invalid signature reference");
  if (typeof signature.name !== "string" || !signature.name) fail("invalid signature name");
  if (!matches(signature.sha256, SHA)) fail("invalid signature sha256");
}

function manifestOf(data: Buffer, reason: string): Json {
  try {
    const { manifest } = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
    if (isObject(manifest)) return manifest;
  } catch {}
  return fail(reason);
}

function validate(delta: unknown, base: Buffer, signature: Buffer) {
  if (!hasKeys(delta, ["manifest", "operations"])) fail("invalid delta object");
  const { manifest, operations } = delta;
  if (!hasKeys(manifest, ["schemaVersion", "base", "target", "operationCount", "copyBytes", "insertBytes"]))
    fail("invalid manifest object");
  if (manifest.schemaVersion !== "ebb.data-delta.v1") fail("unsupported schema");
  identity(manifest.base, "base");
  identity(manifest.target, "target", true);
  integer(manifest.operationCount, 0, "operationCount");
  if (manifest.operationCount > MAX_OPS) fail("operation limit");
  for (const key of ["copyBytes", "insertBytes"]) {
    integer(manifest[key], 0, key);
    if (manifest[key] > MAX_BYTES) fail("byte limit");
  }
  const target = manifest.target;
  if (manifest.copyBytes + manifest.insertBytes !== target.bytes) fail("byte counters");
  if (Math.max(base.length, manifest.base.bytes) + target.bytes > MAX_MEMORY) fail("memory budget");
  if (!Array.isArray(operations) || operations.length !== manifest.operationCount) fail("operation count");
  if (sha256(base) !== manifest.base.sha256 || base.length !== manifest.base.bytes) fail("base identity");
  const baseManifest = manifestOf(base, "base bundle");
  for (const key of ["version", "sequence", "createdAt", "contentDigest"]) {
    if (baseManifest[key] !== manifest.base[key]) fail("base identity");
  }
  let offset = 0;
  let copyBytes = 0;
  let insertBytes = 0;
  const prepared: Buffer[] = [];
  for (const operation of operations as unknown[]) {
    if (!isObject(operation)) fail("operation");
    if (operation.op === "copy") {
      if (!hasKeys(operation, ["op", "from", "to", "at"])) fail("operation");
      integer(operation.at, 0, "at");
      integer(operation.from, 0, "from");
      integer(operation.to, 1, "to");
      if (operation.at !== offset || operation.to <= operation.from) fail("copy offset");
      if (operation.to > base.length || offset + operation.to - operation.from > target.bytes) fail("copy range");
      const length = operation.to - operation.from;
      copyBytes += length;
      offset += length;
      prepared.push(base.subarray(operation.from, operation.to));
    } else if (operation.op === "insert") {
      if (!hasKeys(operation, ["op", "at", "data"])) fail("operation");
      integer(operation.at, 0, "at");
      const data = operation.data;
      if (typeof data !== "string" || !data || !B64.test(data)) fail("bad base64");
      const decoded = Buffer.from(data, "base64");
      if (decoded.toString("base64") !== data) fail("non-canonical base64");
      if (operation.at !== offset || offset + decoded.length > target.bytes) fail("insert range");
      insertBytes += decoded.length;
      offset += decoded.length;
      prepared.push(decoded);
    } else fail("unknown operation");
  }
  if (offset !== target.bytes || copyBytes !== manifest.copyBytes || insertBytes !== manifest.insertBytes)
    fail("output size");
  const out = Buffer.concat(prepared);
  if (out.length !== target.bytes || sha256(out) !== target.sha256) fail("target digest");
  const targetManifest = manifestOf(out, "target bundle");
  for (const key of ["version", "sequence", "createdAt", "contentDigest", "minimumEbbVersion"]) {
    if (targetManifest[key] !== target[key]) fail("target identity");
  }
  if (!signature.length || sha256(signature) !== target.signature.sha256) fail("signature mismatch");
}

/** Compact JSON with sorted keys, the frozen bundle serialization. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    isObject(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item,
  );
}

function buildBundle(
  version: string,
  sequence: number,
  createdAt: string,
  digit: string,
  variant: string,
  padding: string,
) {
  const manifest = {
    schemaVersion: "ebb.data-bundle.v2",
    sequence,
    version,
    createdAt,
    minimumEbbVersion: "0.2.10",
    contentDigest: `sha256:${digit.repeat(64)}`,
    files: [
      { path: "registry/npm.json", kind: "registry", ecosystem: "npm", rules: 1, sha256: "a".repeat(64), bytes: 64 },
    ],
  };
  const files = {
    "registry/npm.json": {
      schemaVersion: "ebb.registry.v2",
      ecosystem: "npm",
      rules: [{ id: "example.", variant, padding }],
    },
  };
  return Buffer.from(`${canonical({ manifest, files })}\n`);
}

const encode = (data: Buffer) => data.toString("base64");

function makeVectors() {
  const padding = "shared-padding-".repeat(40);
  const base = buildBundle("2026.12.20", 1, "2026-12-20T00:00:00Z", "1", "base", padding);
  const target = buildBundle("2026.12.21", 2, "2026-12-21T00:00:00Z", "2", "target", padding);
  const signature = Buffer.from(
    '{"mediaType":"application/vnd.dev.sigstore.bundle+json;version=0.3","synthetic":true}',
  );
  const pad = Buffer.from(padding);
  const baseStart = base.indexOf(pad);
  const targetStart = target.indexOf(pad);
  const first = target.subarray(0, targetStart);
  const last = target.subarray(targetStart + pad.length);
  const operations: Json[] = [];
  if (first.length) operations.push({ op: "insert", at: 0, data: encode(first) });
  operations.push({ op: "copy", from: baseStart, to: baseStart + pad.length, at: first.length });
  if (last.length) operations.push({ op: "insert", at: first.length + pad.length, data: encode(last) });
  const describe = (data: Buffer) => {
    const { version, sequence, createdAt, contentDigest, minimumEbbVersion } = manifestOf(data, "bundle");
    return { version, sequence, createdAt, contentDigest, minimumEbbVersion };
  };
  const { minimumEbbVersion: _, ...baseIdentity } = describe(base);
  const delta = {
    manifest: {
      schemaVersion: "ebb.data-delta.v1",
      base: { ...baseIdentity, bytes: base.length, sha256: sha256(base) } as Json,
      target: {
        ...describe(target),
        bytes: target.length,
        sha256: sha256(target),
        signature: { name: "ebb-data-2026.12.21.json.sigstore.json", sha256: sha256(signature) },
      } as Json,
      operationCount: operations.length,
      copyBytes: pad.length,
      insertBytes: first.length + last.length,
    },
    operations,
  };
  return { base, target, signature, delta };
}

function writeVectors() {
  const { base, target, signature, delta: valid } = makeVectors();
  const cases: Json[] = [];
  const add = (
    id: string,
    category: string,
    description: string,
    delta: Json,
    expected: Json,
    spec = ["ELF-INCR-01"],
    signatureBytes = signature,
  ) =>
    cases.push({
      id,
      spec,
      category,
      description,
      input: { delta, baseBase64: encode(base), signatureBase64: encode(signatureBytes) },
      expected,
    });
  const reject = (
    id: string,
    description: string,
    reason: string,
    edit: (delta: typeof valid) => void,
    spec: string,
  ) => {
    const delta = structuredClone(valid);
    edit(delta);
    add(id, "negative", description, delta, { valid: false, reason }, [spec]);
  };

  add("delta-valid-copy-insert", "positive", "Valid bounded copy plus insert reconstructs the exact target.", valid, {
    valid: true,
    targetSha256: sha256(target),
  });
  reject(
    "delta-unknown-schema",
    "Unknown schema version is rejected.",
    "unsupported schema",
    (d) => (d.manifest.schemaVersion = "ebb.data-delta.v2"),
    "ELF-INCR-01",
  );
  reject(
    "delta-stale-base",
    "Changed base identity is rejected.",
    "base identity",
    (d) => (d.manifest.base.sha256 = "0".repeat(64)),
    "ELF-INCR-03",
  );
  reject(
    "delta-copy-range",
    "Copy range past the base bundle is rejected.",
    "copy range",
    (d) => (d.operations[1]!.to = base.length + 1),
    "ELF-INCR-03",
  );
  reject(
    "delta-operation-count",
    "Operation count mismatch is rejected before reconstruction.",
    "operation count",
    (d) => (d.manifest.operationCount += 1),
    "ELF-INCR-03",
  );
  reject(
    "delta-output-overflow",
    "Declared target size mismatch is rejected.",
    "byte counters",
    (d) => (d.manifest.target.bytes += 1),
    "ELF-INCR-03",
  );
  reject(
    "delta-corrupt-base64",
    "Corrupt base64 insert data is rejected.",
    "bad base64",
    (d) => (d.operations[0]!.data = "not base64!"),
    "ELF-INCR-03",
  );
  reject(
    "delta-target-digest",
    "Reconstructed bytes must match the target SHA-256.",
    "target digest",
    (d) => (d.manifest.target.sha256 = "f".repeat(64)),
    "ELF-INCR-04",
  );
  reject(
    "delta-memory-budget",
    "Declared base plus target over the memory budget is rejected before allocation.",
    "memory budget",
    (d) => {
      const size = 17 * 1024 * 1024;
      d.manifest.base.bytes = size;
      d.manifest.target.bytes = size;
      d.manifest.copyBytes = size;
      d.manifest.insertBytes = 0;
    },
    "ELF-INCR-03",
  );
  add(
    "delta-signature-reference-mismatch",
    "uncertain",
    "A valid recipe with an unexpected signature file is refused.",
    valid,
    { valid: false, reason: "signature mismatch" },
    ["ELF-INCR-04", "ELF-INCR-01"],
    Buffer.from("different-signature"),
  );
  add(
    "delta-full-bundle-selection",
    "uncertain",
    "Absent delta falls back to the full verified bundle.",
    valid,
    { valid: true, selection: "full-bundle", targetSha256: sha256(target) },
    ["ELF-INCR-02", "ELF-INCR-04"],
  );
  writeFileSync(VECTORS, `${JSON.stringify(cases, null, 2)}\n`);
}

function checkVectors() {
  const vectors: Json[] = JSON.parse(readFileSync(VECTORS, "utf8"));
  for (const { id, input, expected } of vectors) {
    let reason: string | undefined;
    try {
      validate(input.delta, Buffer.from(input.baseBase64, "base64"), Buffer.from(input.signatureBase64, "base64"));
    } catch (error) {
      if (!(error instanceof Invalid)) throw error;
      reason = error.message;
    }
    if ((reason === undefined) !== expected.valid || (reason !== undefined && reason !== expected.reason))
      throw new Error(`${id}: expected ${JSON.stringify(expected)}, got ${reason ?? "valid"}`);
  }
  console.log(`validated ${vectors.length} incremental data update vectors`);
}

if (process.argv.includes("--write")) writeVectors();
checkVectors();
