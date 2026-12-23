// Produce the checked-in conformance vectors without using Ebb's own verifier.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

type Json = Record<string, any>;

/** Keys in UTF-16 code unit order, which is the default string sort. */
function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, ordered((value as Json)[key])]),
  );
}

const digest = (data: string) => createHash("sha256").update(data, "utf8").digest("hex");

function entry(path: string, document: unknown, properties: Json) {
  const data = JSON.stringify(ordered(document));
  return { path, ...properties, sha256: digest(data), bytes: Buffer.byteLength(data) };
}

const REGISTRY = "registry/npm.json";
const INDEX = "registry/source-sha256.json";
const V1 = "ebb.data-bundle.v1";
const V2 = "ebb.data-bundle.v2";
const ISSUER = "https://token.actions.githubusercontent.com";
const RELEASE_IDENTITY = String.raw`^https://github\.com/velella-sh/ebb/\.github/workflows/release\.yml@refs/tags/v0\.2\.1$`;

function bundle(index = false) {
  const registry = { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: [] };
  const files: Json = { [REGISTRY]: registry };
  const entries: Json[] = [entry(REGISTRY, registry, { kind: "registry", ecosystem: "npm", rules: 0 })];
  if (index) {
    // U+10000 sorts before U+E000 by UTF-16 code unit, opposite to Unicode code point order.
    const contents = { nested: { "\ue000": ["é", "雪"], "\u{10000}": ["𝄞", -1, 0] } };
    files[INDEX] = contents;
    entries.unshift(entry(INDEX, contents, { kind: "sha-map" }));
  }
  const lines = [...entries]
    .sort((a, b) => (a.path < b.path ? -1 : 1))
    .map((item) => `${item.path} ${item.sha256}\n`)
    .join("");
  return {
    manifest: {
      schemaVersion: V2,
      sequence: 3,
      version: "2026.12.04",
      createdAt: "2026-12-04T00:00:00Z",
      minimumEbbVersion: "0.2.1",
      contentDigest: `sha256:${digest(lines)}`,
      ecosystem: "npm",
      files: entries,
    } as Json,
    files,
  };
}

function vector(
  id: string,
  operation: string,
  clause: string,
  input: Json,
  decision: string,
  reason: string,
  result: Json = {},
) {
  return {
    id,
    spec: [`ELF-DIST-${clause}`],
    profiles: ["signed-distribution"],
    operation,
    input,
    expected: { decision, reason, ...result },
  };
}

type Bundle = ReturnType<typeof bundle>;

function bundleVectors() {
  const make = (name: string, reason = "verified", edit?: (data: Bundle) => void, clause = "03", index = false) => {
    const data = bundle(index);
    edit?.(data);
    return vector(
      `bundle-${name}`,
      "verify-bundle",
      clause,
      { bundle: data, readerVersion: "0.2.2" },
      reason === "verified" ? "accept" : "reject",
      reason,
    );
  };
  const wrongDigest = (data: Bundle) => {
    data.manifest.files[0].sha256 = "0".repeat(64);
    data.manifest.contentDigest = `sha256:${digest(`${REGISTRY} ${"0".repeat(64)}\n`)}`;
  };
  return [
    make("valid"),
    make("missing-file", "file-set", (data) => delete data.files[REGISTRY]),
    make("extra-file", "file-set", (data) => (data.files["registry/extra.json"] = {})),
    make("wrong-size", "file-size", (data) => (data.manifest.files[0].bytes = 1)),
    make("wrong-file-digest", "file-digest", wrongDigest),
    make(
      "wrong-content-digest",
      "content-digest",
      (data) => (data.manifest.contentDigest = `sha256:${"0".repeat(64)}`),
    ),
    make("reordered-keys", "verified", (data) => {
      data.files[REGISTRY] = Object.fromEntries(Object.entries(data.files[REGISTRY]).reverse());
    }),
    make("unicode-utf16-key-order", "verified", undefined, "03", true),
    make(
      "unsupported-format",
      "unsupported-format",
      (data) => (data.manifest.schemaVersion = "ebb.data-bundle.v9"),
      "02",
    ),
    make("newer-reader-required", "minimum-version", (data) => (data.manifest.minimumEbbVersion = "99.0.0"), "02"),
  ];
}

function signatureVectors() {
  const make = (
    name: string,
    decision: string,
    reason: string,
    artifact = "release-log.jsonl",
    signature: string | null = "release-log.jsonl.sigstore.json",
    policy?: Json,
  ) => {
    const input = { artifact, signature, trustedRoot: "trusted_root.json", ...(policy && { policy }) };
    return vector(`signature-${name}`, "verify-signature", "04", input, decision, reason);
  };
  return [
    make("release-log", "accept", "verified"),
    make("tampered-log", "reject", "invalid-signature", "release-log-tampered.jsonl"),
    make("wrong-workflow", "reject", "wrong-identity", undefined, undefined, {
      issuer: ISSUER,
      identityPattern: RELEASE_IDENTITY,
    }),
    make("wrong-issuer", "reject", "wrong-issuer", undefined, undefined, { issuer: "https://issuer.example.invalid" }),
    make("missing-bundle", "reject", "missing-signature", undefined, null),
  ];
}

function updateVectors() {
  const cache: Json = {
    schemaVersion: V2,
    version: "2026.12.03",
    createdAt: "2026-12-03T00:00:00Z",
    sequence: 3,
    contentDigest: `sha256:${"3".repeat(64)}`,
  };
  const incoming: Json = {
    ...cache,
    version: "2026.12.04",
    createdAt: "2026-12-04T00:00:00Z",
    sequence: 4,
    contentDigest: `sha256:${"4".repeat(64)}`,
  };
  const { sequence: _cached, ...legacyCache } = cache;
  const { sequence: _incoming, ...legacyIncoming } = incoming;
  const make = (name: string, decision: string, reason: string, input: Json = {}) =>
    vector(
      `update-${name}`,
      "update",
      "04",
      { cache, incoming, state: "downloaded", ...input },
      decision,
      reason,
      reason === "offline-cache" ? { ageDays: 2 } : {},
    );
  return [
    make("newer", "accept", "new-release"),
    make("older-sequence", "reject", "rollback", { incoming: { ...incoming, sequence: 2 } }),
    make("older-created-at", "reject", "rollback", { incoming: { ...incoming, createdAt: "2026-12-02T00:00:00Z" } }),
    make("older-legacy-version", "reject", "rollback", {
      cache: { ...legacyCache, schemaVersion: V1 },
      incoming: { ...legacyIncoming, schemaVersion: V1, version: "2026.12.02" },
    }),
    make("same-release", "keep", "same-release", { incoming: structuredClone(cache) }),
    make("unsupported-format", "reject", "unsupported-format", {
      incoming: { ...incoming, schemaVersion: "ebb.data-bundle.v9" },
    }),
    make("interrupted-download", "keep", "download-interrupted", { incoming: null, state: "interrupted" }),
    make("offline", "keep", "offline-cache", { incoming: null, state: "offline", now: "2026-12-05T05:30:00Z" }),
    make("offline-no-cache", "reject", "cache-unavailable", { cache: null, incoming: null, state: "offline" }),
  ];
}

const vectors = [...bundleVectors(), ...signatureVectors(), ...updateVectors()];
writeFileSync("conformance/vectors/distribution.json", `${JSON.stringify(vectors, null, 2)}\n`);
