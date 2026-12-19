import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

import { DEFAULT_MAX_REVIEW_AGE_DAYS, validateRegistryV2 } from "./registry.js";
import { decodeRegistry } from "./packed/compact-registry.js";
import { EbbError } from "./errors.js";
import { BUNDLED_ECOSYSTEMS, type BundledEcosystem } from "./data/ecosystems.js";
import { compareStrictSemver } from "./vers/semver.js";

export { BUNDLED_ECOSYSTEMS, type BundledEcosystem };
export const DATA_BUNDLE_V1_SCHEMA_VERSION = "ebb.data-bundle.v1" as const;
export const DATA_BUNDLE_V2_SCHEMA_VERSION = "ebb.data-bundle.v2" as const;
export const DATA_BUNDLE_SCHEMA_VERSION = DATA_BUNDLE_V1_SCHEMA_VERSION;
export const SUPPORTED_BUNDLE_SCHEMA_VERSIONS = [DATA_BUNDLE_V1_SCHEMA_VERSION, DATA_BUNDLE_V2_SCHEMA_VERSION] as const;
export type DataBundleSchemaVersion = (typeof SUPPORTED_BUNDLE_SCHEMA_VERSIONS)[number];

const SHA_MAP_PATH = "registry/github-actions-shas.json";

/**
 * Who may sign a data bundle: the keyless Sigstore certificate must carry this OIDC issuer and an identity
 * (the signing workflow's ref) that matches the pattern. The pattern names the repository, the workflow file, and
 * either a data release tag or the main branch (manual runs).
 */
export const DATA_SIGNER = {
  issuer: "https://token.actions.githubusercontent.com",
  identityPattern:
    "^https://github\\.com/velella-sh/ebb/\\.github/workflows/data-release\\.yml@refs/(?:tags/data-v\\d{4}\\.\\d{2}\\.\\d{2}(?:\\.\\d+)?|heads/main)$",
} as const;

export interface DataBundleFile {
  path: string;
  kind: "registry" | "sha-map";
  ecosystem?: string;
  schemaVersion?: string;
  rules?: number;
  maxReviewAgeDays?: number;
  sha256: string;
  bytes: number;
}

export interface DataBundleManifest {
  schemaVersion: DataBundleSchemaVersion;
  sequence?: number;
  version: string;
  createdAt: string;
  minimumEbbVersion: string;
  contentDigest: string;
  ecosystem?: string;
  digestList?: string[];
  digests?: Record<string, string>;
  files: DataBundleFile[];
}

/** Manifest and files of one distributable lifecycle dataset. */
export interface DataBundle {
  /** Metadata and digests for the dataset files. */
  manifest: DataBundleManifest;
  /** Dataset contents keyed by their manifest paths. */
  files: Record<string, Record<string, unknown>>;
}

export class DataBundleError extends EbbError {
  constructor(message: string) {
    super("data-unavailable", message);
    this.name = "DataBundleError";
  }
}

/**
 * Canonical JSON: object keys sorted by UTF-16 code unit at every level, no insignificant whitespace, integers
 * only. The same data always gives the same text, whatever the formatting or key order of the source files.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new DataBundleError(`Canonical JSON allows integers only, found ${value}.`);
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  throw new DataBundleError(`Cannot write a ${typeof value} as canonical JSON.`);
}

export const sha256Hex = (text: string | Uint8Array): string => createHash("sha256").update(text).digest("hex");

/** The content address of a set of files: SHA-256 of the sorted "<path> <sha256>" lines. */
export function computeContentDigest(files: Array<{ path: string; sha256: string }>): string {
  const lines = [...files]
    .sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
    .map((file) => `${file.path} ${file.sha256}\n`)
    .join("");
  return `sha256:${sha256Hex(lines)}`;
}

function describeFile(_path: string, content: Record<string, unknown>): Pick<DataBundleFile, "sha256" | "bytes"> {
  const canonical = canonicalJson(content);
  return { sha256: sha256Hex(canonical), bytes: Buffer.byteLength(canonical, "utf8") };
}

export interface BuildOptions {
  /** Repository (or package) root holding `registry/`. */
  root?: string;
  /** UTC time supplied by the caller, `YYYY-MM-DDTHH:MM:SSZ`. The build never reads a clock. */
  createdAt: string;
  /** Bundles on the same day take a revision: 2026.10.16 is revision 1, 2026.10.16.2 is revision 2. */
  revision?: number;
  minimumEbbVersion: string;
  /** Format version: "v1" or "v2". Defaults to "v1" unless format="v2", sequence, or ecosystem is specified. */
  format?: "v1" | "v2";
  /** Monotonically increasing sequence number for v2 bundles. */
  sequence?: number;
  /** Scopes bundle to a single ecosystem. */
  ecosystem?: BundledEcosystem;
}

export function bundleVersion(createdAt: string, revision?: number): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(createdAt)) {
    throw new DataBundleError(`createdAt must be UTC like 2026-10-16T09:30:00Z, received "${createdAt}".`);
  }
  if (revision !== undefined && (!Number.isInteger(revision) || revision < 1)) {
    throw new DataBundleError("revision must be a positive integer.");
  }
  const day = createdAt.slice(0, 10).replaceAll("-", ".");
  return revision === undefined ? day : `${day}.${revision}`;
}

async function readJson(root: string, path: string): Promise<Record<string, unknown>> {
  const raw: unknown = JSON.parse(await readFile(resolve(root, path), "utf8"));
  const value = path === SHA_MAP_PATH ? raw : decodeRegistry(raw);
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new DataBundleError(`${path} must be a JSON object.`);
  return value as Record<string, unknown>;
}

/**
 * Builds the data bundle from `registry/`: every registry validated, every file digested, nothing time-dependent.
 * @deprecated Import from `@velella/ebb` instead; subpath imports will be removed in 1.0.
 */
export async function buildDataBundle(options: BuildOptions): Promise<DataBundle> {
  const root = options.root ?? process.cwd();
  const version = bundleVersion(options.createdAt, options.revision);
  const files: Record<string, Record<string, unknown>> = {};
  const entries: DataBundleFile[] = [];
  const ecosystems = options.ecosystem ? [options.ecosystem] : BUNDLED_ECOSYSTEMS;

  for (const ecosystem of ecosystems) {
    const path = `registry/${ecosystem}.json`;
    const content = await readJson(root, path);
    const registry = validateRegistryV2(content);
    if (registry.ecosystem !== ecosystem)
      throw new DataBundleError(`${path} declares ecosystem "${registry.ecosystem}".`);
    files[path] = content;
    entries.push({
      path,
      kind: "registry",
      ecosystem,
      schemaVersion: registry.schemaVersion,
      rules: registry.rules.length,
      maxReviewAgeDays: registry.freshness?.maxReviewAgeDays ?? DEFAULT_MAX_REVIEW_AGE_DAYS,
      ...describeFile(path, content),
    });
  }

  if (!options.ecosystem) {
    const shaMap = await readJson(root, SHA_MAP_PATH);
    files[SHA_MAP_PATH] = shaMap;
    entries.push({ path: SHA_MAP_PATH, kind: "sha-map", ...describeFile(SHA_MAP_PATH, shaMap) });
  }

  entries.sort((left, right) => (left.path < right.path ? -1 : 1));

  const isV2 = options.format === "v2" || options.sequence !== undefined || options.ecosystem !== undefined;
  const schemaVersion = isV2 ? DATA_BUNDLE_V2_SCHEMA_VERSION : DATA_BUNDLE_V1_SCHEMA_VERSION;

  if (!isV2) {
    process.emitWarning(
      'ebb.data-bundle.v1 is deprecated and will be removed in 0.2.7. Use format: "v2" in buildDataBundle().',
      { type: "DeprecationWarning", code: "EBB_BUNDLE_V1" },
    );
  }

  const manifest: DataBundleManifest = {
    schemaVersion,
    version,
    createdAt: options.createdAt,
    minimumEbbVersion: options.minimumEbbVersion,
    contentDigest: computeContentDigest(entries),
    files: entries,
  };

  if (isV2) {
    manifest.sequence = options.sequence ?? options.revision ?? 1;
    manifest.digestList = entries.map((entry) => `${entry.path} ${entry.sha256}`);
    manifest.digests = Object.fromEntries(entries.map((entry) => [entry.path, entry.sha256]));
    if (options.ecosystem) {
      manifest.ecosystem = options.ecosystem;
    }
  }

  return {
    manifest,
    files,
  };
}

/** The bytes that are signed and published: the bundle in canonical JSON plus a final newline. */
export const serializeDataBundle = (bundle: DataBundle): string => `${canonicalJson(bundle)}\n`;

/**
 * Compresses a serialized data bundle or buffer with gzip.
 */
export function compressBundle(bundle: DataBundle | string | Uint8Array): Uint8Array {
  const text =
    typeof bundle === "string" ? bundle : bundle instanceof Uint8Array ? bundle : serializeDataBundle(bundle);
  return gzipSync(typeof text === "string" ? Buffer.from(text, "utf8") : text);
}

/**
 * Decompresses a gzipped data bundle buffer. Returns uncompressed text.
 * If data is not gzipped, returns it decoded as utf8.
 */
export function decompressBundle(data: Uint8Array | string): string {
  if (typeof data === "string") return data;
  if (data.length >= 2 && data[0] === 0x1f && data[1] === 0x8b) {
    return gunzipSync(data).toString("utf8");
  }
  return Buffer.from(data).toString("utf8");
}

/** Numeric ordering of bundle versions such as 2026.10.16 and 2026.10.16.2. */
export function compareBundleVersions(left: string, right: string): number {
  const parts = (version: string) => version.split(".").map(Number);
  const a = parts(left);
  const b = parts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? 1) - (b[index] ?? 1);
    if (difference !== 0) return difference;
  }
  return 0;
}

export interface RollbackCheckTarget {
  version: string;
  createdAt?: string | null | undefined;
  sequence?: number | null | undefined;
}

/**
 * Evaluates whether an incoming bundle is older than the current bundle (rollback attempt).
 * Returns { isRollback: boolean, reason?: string }.
 */
export function checkRollbackGuard(
  current: RollbackCheckTarget,
  incoming: RollbackCheckTarget,
  allowDowngrade = false,
): { isRollback: boolean; reason?: string } {
  if (allowDowngrade) {
    return { isRollback: false };
  }

  // 1. Check sequence number if both are present
  if (
    current.sequence !== undefined &&
    current.sequence !== null &&
    incoming.sequence !== undefined &&
    incoming.sequence !== null
  ) {
    if (incoming.sequence < current.sequence) {
      return {
        isRollback: true,
        reason: `Incoming bundle sequence ${incoming.sequence} is older than active sequence ${current.sequence}.`,
      };
    }
  }

  // 2. Check createdAt if both are present
  if (current.createdAt && incoming.createdAt) {
    if (incoming.createdAt < current.createdAt) {
      return {
        isRollback: true,
        reason: `Incoming bundle created at ${incoming.createdAt} is older than active data created at ${current.createdAt}.`,
      };
    }
  }

  // 3. Check version via compareBundleVersions
  if (current.version && incoming.version) {
    if (compareBundleVersions(incoming.version, current.version) < 0) {
      return {
        isRollback: true,
        reason: `Incoming bundle version ${incoming.version} is older than active version ${current.version}.`,
      };
    }
  }

  return { isRollback: false };
}

/** Bundles that require an older Ebb than this predate `provenance.method` and are normalized after verification. */
export const LEGACY_BUNDLE_BEFORE = "0.2.1";

/** True for a published bundle whose registries use the pre-0.2.1 provenance shape. */
export function isLegacyBundle(manifest: Pick<DataBundleManifest, "minimumEbbVersion">): boolean {
  return (
    SEMVER_PATTERN.test(manifest.minimumEbbVersion) &&
    compareStrictSemver(manifest.minimumEbbVersion, LEGACY_BUNDLE_BEFORE) < 0
  );
}

/**
 * Returns a copy of a legacy registry with `provenance.method` filled in: `imported` for a rule an importer drafted,
 * otherwise `manual`. Nothing else changes, so every other defect still fails validation. Returns the input itself
 * when no rule needs the field.
 */
function withLegacyMethod(content: Record<string, unknown>): { content: Record<string, unknown>; filled: number } {
  const rules = content.rules;
  if (!Array.isArray(rules)) return { content, filled: 0 };
  let filled = 0;
  const normalized = rules.map((rule: unknown) => {
    if (!isBundleObject(rule) || !isBundleObject(rule.provenance) || rule.provenance.method !== undefined) return rule;
    filled++;
    const method = typeof rule.provenance.importer === "string" ? "imported" : "manual";
    return { ...rule, provenance: { ...rule.provenance, method } };
  });
  return filled === 0 ? { content, filled } : { content: { ...content, rules: normalized }, filled };
}

/**
 * Converts a verified legacy bundle to the current contract. The manifest keeps the signed digests, which describe the
 * published bytes, so call this only after {@link dataBundleIntegrityProblems} passed on the original. A current
 * bundle is returned unchanged.
 */
export function normalizeLegacyBundle(bundle: DataBundle): { bundle: DataBundle; legacy: boolean; filled: number } {
  if (!isLegacyBundle(bundle.manifest)) return { bundle, legacy: false, filled: 0 };
  const files: DataBundle["files"] = {};
  let filled = 0;
  for (const [path, content] of Object.entries(bundle.files)) {
    const result = path.endsWith("-shas.json") ? { content, filled: 0 } : withLegacyMethod(content);
    files[path] = result.content;
    filled += result.filled;
  }
  return { bundle: { manifest: bundle.manifest, files }, legacy: true, filled };
}

/**
 * Checks that a bundle is internally consistent: every listed file is present with the listed digest, size, and
 * registry facts, nothing extra is present, and the content address matches. Returns the problems found.
 */
export function dataBundleIntegrityProblems(bundle: DataBundle): string[] {
  const problems: string[] = [];
  const listed = new Set<string>();
  const legacy = isLegacyBundle(bundle.manifest);
  for (const entry of bundle.manifest.files) {
    if (listed.has(entry.path)) problems.push(`${entry.path} is listed twice.`);
    listed.add(entry.path);
    const content = bundle.files[entry.path];
    if (!content) {
      problems.push(`${entry.path} is listed but missing.`);
      continue;
    }
    let actual: Pick<DataBundleFile, "sha256" | "bytes">;
    try {
      actual = describeFile(entry.path, content);
    } catch (error) {
      problems.push(`${entry.path}: ${(error as Error).message}`);
      continue;
    }
    if (actual.sha256 !== entry.sha256) problems.push(`${entry.path} does not match its digest.`);
    else if (actual.bytes !== entry.bytes)
      problems.push(`${entry.path} has ${actual.bytes} bytes, not ${entry.bytes}.`);
    if (entry.kind === "registry") {
      try {
        const registry = validateRegistryV2(legacy ? withLegacyMethod(content).content : content);
        if (registry.ecosystem !== entry.ecosystem)
          problems.push(`${entry.path} declares ecosystem "${registry.ecosystem}", not "${entry.ecosystem}".`);
        if (registry.rules.length !== entry.rules)
          problems.push(`${entry.path} has ${registry.rules.length} rules, not ${entry.rules}.`);
      } catch (error) {
        problems.push(`${entry.path} is not a valid registry: ${(error as Error).message.split("\n")[0]}`);
      }
    }
  }
  for (const path of Object.keys(bundle.files))
    if (!listed.has(path)) problems.push(`${path} is present but not listed.`);
  if (computeContentDigest(bundle.manifest.files) !== bundle.manifest.contentDigest)
    problems.push("The content digest does not match the listed files.");
  return problems;
}

const VERSION_PATTERN = /^\d{4}\.(?:0[1-9]|1[0-2])\.(?:0[1-9]|[12]\d|3[01])(?:\.[1-9]\d*)?$/;
const CREATED_AT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PATH_PATTERN = /^registry\/[a-z0-9][a-z0-9-]*\.json$/;

/** Manifest fields that must be strings matching a pattern, with the problem to report when one does not. */
const MANIFEST_STRING_FIELDS: ReadonlyArray<readonly [key: string, pattern: RegExp, problem: string]> = [
  ["version", VERSION_PATTERN, "The version must look like 2026.10.16."],
  ["createdAt", CREATED_AT_PATTERN, "createdAt must be UTC like 2026-10-16T09:30:00Z."],
  ["minimumEbbVersion", SEMVER_PATTERN, "minimumEbbVersion must be a semantic version."],
  ["contentDigest", /^sha256:[a-f0-9]{64}$/, "The content digest is malformed."],
];

function isBundleObject(item: unknown): item is Record<string, unknown> {
  return typeof item === "object" && item !== null && !Array.isArray(item);
}

function manifestProblems(manifest: Record<string, unknown>): string[] {
  const problems: string[] = [];
  if (
    manifest.schemaVersion !== DATA_BUNDLE_V1_SCHEMA_VERSION &&
    manifest.schemaVersion !== DATA_BUNDLE_V2_SCHEMA_VERSION
  ) {
    problems.push(`Unsupported bundle format "${String(manifest.schemaVersion)}".`);
  }
  for (const [key, pattern, problem] of MANIFEST_STRING_FIELDS) {
    const field = manifest[key];
    if (typeof field !== "string" || !pattern.test(field)) problems.push(problem);
  }
  if (manifest.schemaVersion === DATA_BUNDLE_V2_SCHEMA_VERSION) {
    if (
      manifest.sequence !== undefined &&
      (!Number.isInteger(manifest.sequence) || (manifest.sequence as number) < 1)
    ) {
      problems.push("The sequence number must be a positive integer.");
    }
    if (manifest.digestList !== undefined && !Array.isArray(manifest.digestList)) {
      problems.push("digestList must be an array of strings.");
    }
    if (manifest.ecosystem !== undefined && typeof manifest.ecosystem !== "string") {
      problems.push("ecosystem must be a string.");
    }
  }
  return problems;
}

/** The problem with one manifest file entry, or undefined when it is well formed. */
function manifestEntryProblem(entry: unknown): string | undefined {
  if (!isBundleObject(entry) || typeof entry.path !== "string" || !PATH_PATTERN.test(entry.path))
    return "A manifest entry has an unsafe or missing path.";
  if (
    typeof entry.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(entry.sha256) ||
    !Number.isInteger(entry.bytes) ||
    (entry.kind !== "registry" && entry.kind !== "sha-map")
  )
    return `${entry.path} has a malformed manifest entry.`;
  return undefined;
}

/**
 * Checks the shape of a parsed bundle by hand (the published JSON Schema is the reference; this is the runtime
 * form, so the package needs no schema validator). Returns the problems found; an empty list means the document
 * can be handed to {@link dataBundleIntegrityProblems}.
 */
export function dataBundleShapeProblems(value: unknown): string[] {
  if (!isBundleObject(value) || !isBundleObject(value.manifest) || !isBundleObject(value.files))
    return ["The bundle must have a manifest and files."];
  const manifest = value.manifest;
  const problems = manifestProblems(manifest);
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    problems.push("The manifest lists no files.");
    return problems;
  }
  for (const entry of manifest.files as unknown[]) {
    const problem = manifestEntryProblem(entry);
    if (problem !== undefined) problems.push(problem);
  }
  for (const [path, content] of Object.entries(value.files))
    if (!PATH_PATTERN.test(path) || !isBundleObject(content)) problems.push(`${path} is not a valid bundle file.`);
  return problems;
}

/** The registries and the SHA map a complete bundle must carry, so a partial bundle is never half-used. */
export const REQUIRED_BUNDLE_PATHS: readonly string[] = [
  ...BUNDLED_ECOSYSTEMS.map((ecosystem) => `registry/${ecosystem}.json`),
  SHA_MAP_PATH,
];
