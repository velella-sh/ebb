import { gzipSync } from "node:zlib";
import { canonicalJson, sha256Hex } from "../data-bundle.js";
import { DataUpdateError } from "./types.js";

export const DATA_DELTA_SCHEMA_VERSION = "ebb.data-delta.v1" as const;
export const MAX_DELTA_OPERATIONS = 100_000;
export const MAX_DELTA_OUTPUT_BYTES = 20 * 1024 * 1024;
/** The default budget, and all that 0.3.x readers accept: they fail on more instead of downloading the full bundle. */
export const MAX_DELTA_MEMORY_BYTES = 32 * 1024 * 1024;
/** What `ebb update` accepts: two bundles at the output limit, so deltas last as long as full updates do. */
export const LARGE_DELTA_MEMORY_BYTES = 2 * MAX_DELTA_OUTPUT_BYTES;
const MAXIMUM_DELTA_BYTES = 8 * 1024 * 1024;
const BLOCK_BYTES = 32;

export interface DataDeltaBase {
  version: string;
  sequence: number;
  createdAt: string;
  contentDigest: string;
  bytes: number;
  sha256: string;
}

export interface DataDeltaTarget extends DataDeltaBase {
  minimumEbbVersion: string;
  signature: { name: string; sha256: string };
}

export type DataDeltaOperation =
  { op: "copy"; from: number; to: number; at: number } | { op: "insert"; at: number; data: string };

export interface DataDeltaManifest {
  schemaVersion: typeof DATA_DELTA_SCHEMA_VERSION;
  base: DataDeltaBase;
  target: DataDeltaTarget;
  operationCount: number;
  copyBytes: number;
  insertBytes: number;
}

export interface DataDelta {
  manifest: DataDeltaManifest;
  operations: DataDeltaOperation[];
}

export class DataDeltaError extends DataUpdateError {
  constructor(message: string, suggestedStep?: string) {
    super(message, "data-update-failed", suggestedStep);
    this.name = "DataDeltaError";
  }
}

function bundleIdentity(bytes: Uint8Array, label: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    throw new DataDeltaError(`The ${label} bundle is not valid JSON.`);
  }
  const manifest = (parsed as { manifest?: Record<string, unknown> } | null)?.manifest;
  if (
    !manifest ||
    manifest.schemaVersion !== "ebb.data-bundle.v2" ||
    typeof manifest.version !== "string" ||
    typeof manifest.sequence !== "number" ||
    typeof manifest.createdAt !== "string" ||
    typeof manifest.contentDigest !== "string" ||
    typeof manifest.minimumEbbVersion !== "string"
  ) {
    throw new DataDeltaError(`The ${label} bundle does not have an ebb.data-bundle.v2 manifest.`);
  }
  return manifest as {
    version: string;
    sequence: number;
    createdAt: string;
    contentDigest: string;
    minimumEbbVersion: string;
  };
}

export function serializeDataDelta(delta: DataDelta): string {
  return `${canonicalJson(delta)}\n`;
}

function isCount(value: unknown, minimum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum;
}

/** Checks the schema, bounds and memory budget without allocating the target. */
export function validateDataDeltaManifest(
  value: unknown,
  baseBytes: number,
  memoryBytes = MAX_DELTA_MEMORY_BYTES,
): DataDeltaManifest {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new DataDeltaError("The delta manifest is not an object.");
  const manifest = value as Partial<DataDeltaManifest>;
  if (manifest.schemaVersion !== DATA_DELTA_SCHEMA_VERSION)
    throw new DataDeltaError(`Unsupported schema for delta: ${String(manifest.schemaVersion)}.`);
  const checkIdentity = (label: string, item: unknown): DataDeltaBase => {
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw new DataDeltaError(`The delta ${label} identity is missing.`);
    const row = item as Record<string, unknown>;
    if (
      typeof row.version !== "string" ||
      !isCount(row.sequence, 1) ||
      typeof row.createdAt !== "string" ||
      typeof row.contentDigest !== "string" ||
      typeof row.sha256 !== "string" ||
      !isCount(row.bytes, 0)
    )
      throw new DataDeltaError(`The delta ${label} identity is incomplete.`);
    if (!/^[a-f0-9]{64}$/u.test(row.sha256)) throw new DataDeltaError(`The delta ${label} SHA-256 is invalid.`);
    if (row.bytes > MAX_DELTA_OUTPUT_BYTES)
      throw new DataDeltaError(`The delta ${label} bundle is larger than ${MAX_DELTA_OUTPUT_BYTES} bytes.`);
    return row as unknown as DataDeltaBase;
  };
  const base = checkIdentity("base", manifest.base);
  const target = checkIdentity("target", manifest.target) as unknown as Record<string, unknown>;
  if (typeof target.minimumEbbVersion !== "string")
    throw new DataDeltaError("The delta target minimumEbbVersion is missing.");
  const signature = target.signature;
  if (!signature || typeof signature !== "object" || Array.isArray(signature))
    throw new DataDeltaError("The delta target signature reference is missing.");
  const sig = signature as Record<string, unknown>;
  if (
    typeof sig.name !== "string" ||
    !sig.name ||
    typeof sig.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/u.test(sig.sha256)
  )
    throw new DataDeltaError("The delta target signature reference is invalid.");
  if (!isCount(manifest.operationCount, 0) || manifest.operationCount > MAX_DELTA_OPERATIONS)
    throw new DataDeltaError(`The delta operation count must be between 0 and ${MAX_DELTA_OPERATIONS}.`);
  if (!isCount(manifest.copyBytes, 0) || !isCount(manifest.insertBytes, 0))
    throw new DataDeltaError("The delta byte counters are invalid.");
  if (manifest.copyBytes + manifest.insertBytes !== target.bytes)
    throw new DataDeltaError("The delta byte counters do not add up to the target size.");
  if (Math.max(baseBytes, base.bytes) + target.bytes > memoryBytes)
    throw new DataDeltaError(`The delta exceeds the ${memoryBytes}-byte memory budget.`);
  return manifest as DataDeltaManifest;
}

export interface CreateDataDeltaOptions {
  signature: { name: string; bytes: Uint8Array };
}

/** Builds a deterministic block-copy delta, or returns undefined when compressed delivery is not smaller. */
export function createDataDelta(
  baseBytes: Uint8Array,
  targetBytes: Uint8Array,
  options: CreateDataDeltaOptions,
): DataDelta | undefined {
  const baseManifest = bundleIdentity(baseBytes, "base");
  const targetManifest = bundleIdentity(targetBytes, "target");
  if (baseBytes.byteLength > MAX_DELTA_OUTPUT_BYTES || targetBytes.byteLength > MAX_DELTA_OUTPUT_BYTES)
    return undefined;
  if (baseBytes.byteLength + targetBytes.byteLength > LARGE_DELTA_MEMORY_BYTES) return undefined;

  if (options.signature.name.length === 0) throw new DataDeltaError("The target signature name is required.");

  const index = new Map<string, number>();
  for (let offset = 0; offset + BLOCK_BYTES <= baseBytes.byteLength; offset += BLOCK_BYTES) {
    const key = Buffer.from(baseBytes.subarray(offset, offset + BLOCK_BYTES)).toString("latin1");
    if (!index.has(key)) index.set(key, offset);
  }

  const operations: DataDeltaOperation[] = [];
  let copyBytes = 0;
  let insertBytes = 0;
  let targetOffset = 0;
  let literalStart = 0;
  const flushInsert = (end: number) => {
    if (end <= literalStart) return;
    const data = Buffer.from(targetBytes.subarray(literalStart, end));
    insertBytes += data.byteLength;
    operations.push({ op: "insert", at: literalStart, data: data.toString("base64") });
  };

  while (targetOffset < targetBytes.byteLength) {
    let matchFrom = -1;
    let matchLength = 0;
    if (targetOffset + BLOCK_BYTES <= targetBytes.byteLength) {
      const key = Buffer.from(targetBytes.subarray(targetOffset, targetOffset + BLOCK_BYTES)).toString("latin1");
      const candidate = index.get(key);
      if (candidate !== undefined) {
        let length = BLOCK_BYTES;
        while (
          candidate + length < baseBytes.byteLength &&
          targetOffset + length < targetBytes.byteLength &&
          baseBytes[candidate + length] === targetBytes[targetOffset + length]
        )
          length++;
        matchFrom = candidate;
        matchLength = length;
      }
    }
    if (matchLength === 0) {
      targetOffset++;
      if (operations.length >= MAX_DELTA_OPERATIONS) return undefined;
      continue;
    }
    flushInsert(targetOffset);
    literalStart = targetOffset + matchLength;
    const at = targetOffset;
    const last = operations.at(-1);
    if (
      last?.op === "copy" &&
      last.from + (last.to - last.from) === matchFrom &&
      last.at + (last.to - last.from) === at
    ) {
      last.to = matchFrom + matchLength;
    } else {
      operations.push({ op: "copy", from: matchFrom, to: matchFrom + matchLength, at });
    }
    copyBytes += matchLength;
    targetOffset += matchLength;
    if (operations.length > MAX_DELTA_OPERATIONS) return undefined;
  }
  flushInsert(targetBytes.byteLength);
  if (operations.length > MAX_DELTA_OPERATIONS) return undefined;

  const delta: DataDelta = {
    manifest: {
      schemaVersion: DATA_DELTA_SCHEMA_VERSION,
      base: {
        version: baseManifest.version,
        sequence: baseManifest.sequence,
        createdAt: baseManifest.createdAt,
        contentDigest: baseManifest.contentDigest,
        bytes: baseBytes.byteLength,
        sha256: sha256Hex(baseBytes),
      },
      target: {
        version: targetManifest.version,
        sequence: targetManifest.sequence,
        createdAt: targetManifest.createdAt,
        contentDigest: targetManifest.contentDigest,
        minimumEbbVersion: targetManifest.minimumEbbVersion,
        bytes: targetBytes.byteLength,
        sha256: sha256Hex(targetBytes),
        signature: { name: options.signature.name, sha256: sha256Hex(options.signature.bytes) },
      },
      operationCount: operations.length,
      copyBytes,
      insertBytes,
    },
    operations,
  };
  validateDataDeltaManifest(delta.manifest, baseBytes.byteLength, LARGE_DELTA_MEMORY_BYTES);
  const deltaText = serializeDataDelta(delta);
  if (gzipSync(deltaText, { level: 9 }).length >= gzipSync(targetBytes, { level: 9 }).length) return undefined;
  return delta;
}

export function parseDataDelta(bytes: Uint8Array | string, memoryBytes = MAX_DELTA_MEMORY_BYTES): DataDelta {
  const input = Buffer.from(bytes);
  if (input.byteLength > MAXIMUM_DELTA_BYTES)
    throw new DataDeltaError(`The delta file is larger than the ${MAXIMUM_DELTA_BYTES}-byte limit.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.toString("utf8"));
  } catch {
    throw new DataDeltaError("The delta file is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new DataDeltaError("The delta file is not an object.");
  const row = parsed as { manifest?: unknown; operations?: unknown };
  if (!row.manifest || !Array.isArray(row.operations))
    throw new DataDeltaError("The delta file must have a manifest and operations.");
  const manifest = validateDataDeltaManifest(row.manifest, 0, memoryBytes);
  return { manifest, operations: row.operations as DataDeltaOperation[] };
}

export function deltaBaseMatches(delta: DataDelta, baseBytes: Uint8Array): boolean {
  const base = delta.manifest.base;
  return (
    base.bytes === baseBytes.byteLength &&
    base.sha256 === sha256Hex(baseBytes) &&
    (() => {
      try {
        const manifest = bundleIdentity(baseBytes, "base");
        return (
          manifest.version === base.version &&
          manifest.sequence === base.sequence &&
          manifest.createdAt === base.createdAt &&
          manifest.contentDigest === base.contentDigest
        );
      } catch {
        return false;
      }
    })()
  );
}

export function checkDeltaTargetSignature(delta: DataDelta, signatureBytes: Uint8Array, name?: string): void {
  const expected = delta.manifest.target.signature;
  if (name !== undefined && name !== expected.name)
    throw new DataDeltaError(`The target signature asset is ${name}, but the delta names ${expected.name}.`);
  if (sha256Hex(signatureBytes) !== expected.sha256)
    throw new DataDeltaError("Signature mismatch: the target signature does not match the digest named in the delta.");
}

/** Validates all ranges and budgets first, then reconstructs and verifies the exact target bytes. */
export function reconstructDataDelta(
  delta: DataDelta,
  baseBytes: Uint8Array,
  memoryBytes = MAX_DELTA_MEMORY_BYTES,
): Uint8Array {
  const manifest = validateDataDeltaManifest(delta.manifest, baseBytes.byteLength, memoryBytes);
  if (!deltaBaseMatches(delta, baseBytes))
    throw new DataDeltaError("The supplied base bundle does not match the delta base identity.");
  if (delta.operations.length !== manifest.operationCount)
    throw new DataDeltaError("The delta operation count does not match its manifest.");
  let offset = 0;
  let copies = 0;
  let inserts = 0;
  type Prepared = { copy: { from: number; to: number; length: number } } | { insert: { data: Uint8Array } };
  const validated: Prepared[] = [];
  for (const operation of delta.operations) {
    if (!operation || typeof operation !== "object")
      throw new DataDeltaError("The delta contains an invalid operation.");
    const at = (operation as { at?: unknown }).at;
    if (!isCount(at, 0) || at !== offset)
      throw new DataDeltaError("Delta operations must be ordered and contiguous from offset 0.");
    if ((operation as { op?: unknown }).op === "copy") {
      const copy = operation as Extract<DataDeltaOperation, { op: "copy" }>;
      if (!isCount(copy.from, 0) || !isCount(copy.to, 1) || copy.to <= copy.from)
        throw new DataDeltaError("The delta contains an invalid copy range.");
      if (copy.to > baseBytes.byteLength) throw new DataDeltaError("A delta copy range exceeds the base bundle.");
      const length = copy.to - copy.from;
      if (offset + length > manifest.target.bytes)
        throw new DataDeltaError("The delta writes past the declared target size.");
      copies += length;
      offset += length;
      validated.push({ copy: { from: copy.from, to: copy.to, length } });
    } else if ((operation as { op?: unknown }).op === "insert") {
      const insert = operation as Extract<DataDeltaOperation, { op: "insert" }>;
      if (typeof insert.data !== "string" || insert.data.length === 0)
        throw new DataDeltaError("The delta contains an empty or invalid insert.");
      if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(insert.data))
        throw new DataDeltaError("The delta contains bad base64 insert data.");
      const data = Buffer.from(insert.data, "base64");
      if (data.toString("base64") !== insert.data)
        throw new DataDeltaError("The delta contains bad base64 insert data.");
      if (offset + data.byteLength > manifest.target.bytes)
        throw new DataDeltaError("The delta writes past the declared target size.");
      inserts += data.byteLength;
      offset += data.byteLength;
      validated.push({ insert: { data } });
    } else {
      throw new DataDeltaError("The delta contains an unknown operation.");
    }
  }
  if (offset !== manifest.target.bytes) throw new DataDeltaError("The delta output size does not match its manifest.");
  if (copies !== manifest.copyBytes || inserts !== manifest.insertBytes)
    throw new DataDeltaError("The delta byte counters do not match its operations.");

  const output = new Uint8Array(manifest.target.bytes);
  let cursor = 0;
  for (const operation of validated) {
    if ("copy" in operation) {
      output.set(baseBytes.subarray(operation.copy.from, operation.copy.to), cursor);
      cursor += operation.copy.length;
    } else {
      output.set(operation.insert.data, cursor);
      cursor += operation.insert.data.byteLength;
    }
  }
  if (sha256Hex(output) !== manifest.target.sha256)
    throw new DataDeltaError("The reconstructed target digest does not match the delta SHA-256.");
  let targetManifest: ReturnType<typeof bundleIdentity>;
  try {
    targetManifest = bundleIdentity(output, "target");
  } catch (error) {
    throw new DataDeltaError((error as Error).message);
  }
  const target = manifest.target;
  if (
    targetManifest.version !== target.version ||
    targetManifest.sequence !== target.sequence ||
    targetManifest.createdAt !== target.createdAt ||
    targetManifest.contentDigest !== target.contentDigest ||
    targetManifest.minimumEbbVersion !== target.minimumEbbVersion
  )
    throw new DataDeltaError("The reconstructed target bundle does not match the delta target identity.");
  return output;
}
