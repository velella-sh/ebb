import { fileURLToPath } from "node:url";
import { decodeRegistry } from "./packed/compact-registry.js";
import { readPackedIndex } from "./packed/packed-index.js";
import { verdictReaders } from "./packed/verdict-rules.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import {
  DATA_BUNDLE_V2_SCHEMA_VERSION,
  dataBundleIntegrityProblems,
  dataBundleShapeProblems,
  DataBundleError,
  normalizeLegacyBundle,
  REQUIRED_BUNDLE_PATHS,
} from "./data-bundle.js";
import type { DataBundle } from "./data-bundle.js";
import { DataSignatureError, verifyArtifactSignature } from "./data-signature.js";
import type { SignerPolicy, VerifiedSigner } from "./data-signature.js";
import { defaultCacheDirectory } from "./cache-paths.js";
import { findPackageFileSync } from "./package-files.js";
import { clearRegistryCache } from "./registry.js";
import { compareStrictSemver } from "./vers/semver.js";
import { VERSION } from "./version.js";
import { EbbError } from "./errors.js";
import { BUNDLED_ECOSYSTEMS, clearLoadedEcosystems, setNodeLoaderProvider } from "./data/load.js";

import type { DataLoader } from "./data/loader.js";
import type { PackedRoutes } from "./site-routes.js";

// Connect active data resolver to the data loader subsystem in Node
setNodeLoaderProvider(getActiveDataSync);

const infrastructureRegistryPath = "registry/infrastructure.json";
const distroRegistryPath = "registry/distro.json";
const helmChartsRegistryPath = "registry/helm-charts.json";
/** Registries a historical full bundle may lack, with the first Ebb version whose bundles must carry them. */
const LATER_REGISTRIES: Readonly<Record<string, { ecosystem: string; since: string }>> = {
  [infrastructureRegistryPath]: { ecosystem: "infrastructure", since: "0.2.2" },
  [distroRegistryPath]: { ecosystem: "distro", since: "0.2.4" },
  [helmChartsRegistryPath]: { ecosystem: "helm-charts", since: "0.2.4" },
};

// Deno loads JSR modules over HTTPS. Their packaged registries are importable modules, not local files.
const bundledRegistries = import.meta.url.startsWith("file:")
  ? undefined
  : (await import("./data/bundled-data.js")).BUNDLED_DATA;

export type DataSourceKind = "bundled" | "cache" | "pinned";

export interface DataSourceInfo {
  source: DataSourceKind;
  /** Bundle version for cached data; the Ebb release for bundled data. */
  version: string;
  /** When the bundle was built; null for bundled data, which carries no build time. */
  createdAt: string | null;
  contentDigest: string | null;
  /** The most recent review date among the rules in use: how fresh the evidence is. */
  reviewedThrough: string;
  signer: VerifiedSigner | null;
  /** Why cached data was not used, or other things worth showing the user. */
  warnings: string[];
}

export interface ActiveData extends DataLoader {
  info: DataSourceInfo;
  /** Sequence of the verified bundle used by the cache updater. */
  readonly sequence?: number;
  /** Reads one data file (for example `registry/npm.json`) as parsed JSON. */
  read(path: string): Promise<unknown>;
  /** Synchronous form of {@link read}; same bytes, no I/O beyond what resolving already did. */
  readSync(path: string): unknown;
  /** @internal Confirm route membership in an already-read bundled registry. */
  hasBundledRule?(id: string): boolean;
}

/** Options for selecting the local lifecycle dataset. */
export interface DataSourceOptions {
  /** Directory holding downloaded data; see {@link defaultCacheDirectory}. */
  cacheDirectory?: string;
  /** Reader version used to check bundle compatibility. */
  ebbVersion?: string;
  /**
   * Use exactly this data: a bundle version such as `2026.10.01` that is in the cache, or `bundled` for the data
   * shipped with this release. Unlike the automatic choice, a pin that cannot be met is an error, never a quiet
   * fallback, so a CI run that pins its data either uses it or stops.
   */
  pinnedVersion?: string;
  /** Policy identifying acceptable signers for verified bundles. */
  signerPolicy?: SignerPolicy;
  /** Trusted root used when verifying signatures. */
  trustedRoot?: Parameters<typeof verifyArtifactSignature>[3];
  /**
   * Replaces the signature check. Only tests use this, to exercise everything after the signature (format,
   * compatibility, digests, fallback) without a signature made by Ebb's data release workflow, which cannot be
   * produced offline. The default is the real Sigstore verification.
   */
  verifySignature?: (bytes: Uint8Array, signatureJson: string) => VerifiedSigner;
}

export class DataPinError extends EbbError {
  /** True when the pin is not a data version at all (a usage error), false when it names data that cannot be used. */
  readonly malformed: boolean;
  /** True when the pinned version is simply not in the cache, so downloading it is the way out. */
  readonly missing: boolean;

  constructor(message: string, malformed = false, missing = false) {
    super(malformed ? "invalid-data-version" : "data-unavailable", message);
    this.malformed = malformed;
    this.missing = missing;
    this.name = "DataPinError";
  }
}

export const BUNDLE_FILE = "bundle.json";
export const SIGNATURE_FILE = "bundle.json.sigstore.json";
export const ACTIVE_FILE = "active.json";

export { defaultCacheDirectory };

export const cachedBundleDirectory = (cache: string, version: string): string => join(cache, "data", version);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The latest `provenance.reviewedAt` among the rules of the given registries. */
export function reviewedThrough(registries: Array<Record<string, unknown>>): string {
  let latest = "";
  for (const registry of registries) {
    for (const rule of Array.isArray(registry.rules) ? registry.rules : []) {
      const reviewed = isObject(rule) && isObject(rule.provenance) ? rule.provenance.reviewedAt : undefined;
      if (typeof reviewed === "string" && reviewed > latest) latest = reviewed;
    }
  }
  return latest;
}

export interface VerifiedDataBundle {
  /** The bundle in the current contract. A legacy bundle is normalized after its signature and digests verified. */
  bundle: DataBundle;
  signer: VerifiedSigner;
  /** True when the published bundle predates the current provenance shape and was normalized. */
  legacy?: boolean;
}

/** @internal Verify a detached data artifact with the reader's configured signer policy. */
export function verifyDataArtifact(
  bytes: Uint8Array,
  signatureJson: string,
  options: DataSourceOptions,
  uncompressed?: Uint8Array,
): VerifiedSigner {
  const verifySignature = options.verifySignature ?? configured.verifySignature;
  if (verifySignature) return verifySignature(bytes, signatureJson);

  try {
    return verifyArtifactSignature(bytes, signatureJson, options.signerPolicy, options.trustedRoot);
  } catch (error) {
    if (uncompressed && error instanceof DataSignatureError && error.message.includes("digest mismatch")) {
      return verifyArtifactSignature(uncompressed, signatureJson, options.signerPolicy, options.trustedRoot);
    }
    throw error;
  }
}

/**
 * Verifies a downloaded bundle and refuses it unless everything holds: the signature (checked on the exact bytes,
 * before they are trusted enough to parse), the format, compatibility with this Ebb release, completeness, and the
 * digests of every file. Throws {@link DataBundleError} with the reason.
 */
export function verifyDataBundle(
  bytes: Uint8Array,
  signatureJson: string,
  options: DataSourceOptions = {},
): VerifiedDataBundle {
  let rawBytes = bytes;
  let isGzip = false;
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    isGzip = true;
    try {
      rawBytes = gunzipSync(bytes);
    } catch {
      throw new DataBundleError("The bundle is gzipped but corrupted.");
    }
  }

  let signer: VerifiedSigner;
  try {
    signer = verifyDataArtifact(bytes, signatureJson, options, isGzip ? rawBytes : undefined);
  } catch (error) {
    if (error instanceof DataSignatureError) throw new DataBundleError(error.message);
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(rawBytes).toString("utf8"));
  } catch {
    throw new DataBundleError("The bundle is not valid JSON.");
  }
  const [shapeProblem] = dataBundleShapeProblems(parsed);
  if (shapeProblem !== undefined) throw new DataBundleError(shapeProblem);
  const bundle = parsed as DataBundle;

  const minimum = bundle.manifest.minimumEbbVersion;
  if (compareStrictSemver(options.ebbVersion ?? VERSION, minimum) < 0) {
    throw new DataBundleError(`The bundle needs Ebb ${minimum} or newer.`);
  }
  const listed = new Set(bundle.manifest.files.map((file) => file.path));
  const required = bundle.manifest.ecosystem ? [`registry/${bundle.manifest.ecosystem}.json`] : REQUIRED_BUNDLE_PATHS;
  const missing = required.filter((path) => {
    const later = LATER_REGISTRIES[path];
    const mayBeAbsent =
      !bundle.manifest.ecosystem && later !== undefined && compareStrictSemver(minimum, later.since) < 0;
    return !listed.has(path) && !mayBeAbsent;
  });
  if (missing.length > 0) throw new DataBundleError(`The bundle is incomplete: ${missing.join(", ")} missing.`);
  const [integrityProblem] = dataBundleIntegrityProblems(bundle);
  if (integrityProblem !== undefined) throw new DataBundleError(integrityProblem);
  const normalized = normalizeLegacyBundle(bundle);
  return normalized.legacy ? { bundle: normalized.bundle, signer, legacy: true } : { bundle, signer };
}

function readBundledSync(path: string): unknown {
  if (bundledRegistries) {
    const ecosystem = /^registry\/([^/]+)\.json$/.exec(path)?.[1];
    if (ecosystem && Object.hasOwn(bundledRegistries, ecosystem)) return bundledRegistries[ecosystem];
  }
  return decodeRegistry(JSON.parse(readFileSync(findPackageFileSync(path, import.meta.url), "utf8")));
}

let packedRoutes: PackedRoutes | undefined;

/** @internal Shared manifest for the installed package's route catalogue and registry index. */
export function readPackedRoutes(): PackedRoutes {
  return (packedRoutes ??= JSON.parse(
    readFileSync(new URL("./public-rule-routes.json", import.meta.url), "utf8"),
  ) as PackedRoutes);
}

/** @internal A source checkout or older build can still derive the metadata by reading its registry. */
function packagedMetadata(): PackedRoutes | undefined {
  if (!import.meta.url.startsWith("file:")) return undefined;
  try {
    return readPackedRoutes();
  } catch {
    return undefined;
  }
}

export const routeIdsDigest = (ids: readonly string[]) => createHash("sha256").update(ids.join("\n")).digest("hex");
export const REGISTRY_DIGEST_WIDTH = 43;

function bundledData(warnings: string[], ebbVersion: string): ActiveData {
  let cachedReviewedThrough: string | undefined;
  const cache = new Map<string, unknown>();
  const verifiedIds = new Map<string, Set<string>>();
  const indexedIds = new Map<string, readonly { id: string }[]>();
  const readSync = (path: string): unknown => {
    if (!cache.has(path)) cache.set(path, readBundledSync(path));
    return cache.get(path);
  };
  const data: ActiveData = {
    info: {
      source: "bundled",
      version: ebbVersion,
      createdAt: null,
      contentDigest: null,
      get reviewedThrough(): string {
        cachedReviewedThrough ??= packagedMetadata()?.reviewedThrough;
        if (cachedReviewedThrough === undefined) {
          const registries = REQUIRED_BUNDLE_PATHS.filter((path) => !path.endsWith("-shas.json")).map(readSync);
          cachedReviewedThrough = reviewedThrough(registries as Array<Record<string, unknown>>);
        }
        return cachedReviewedThrough;
      },
      signer: null,
      warnings,
    },
    readSync,
    registryOwners(identity) {
      return packagedMetadata()?.registryOwners?.[identity];
    },
    hasBundledRule(id) {
      const digests = packagedMetadata()?.registryDigests;
      if (!digests) return false;
      for (const ecosystem of BUNDLED_ECOSYSTEMS) {
        const path = `registry/${ecosystem}.json`;
        const content = cache.get(path) as { rules: { id: string }[] } | undefined;
        const rules = indexedIds.get(path) ?? content?.rules;
        if (!rules) continue;
        const index = BUNDLED_ECOSYSTEMS.findIndex((ecosystem) => path === `registry/${ecosystem}.json`);
        if (index < 0) continue;
        const offset = index * REGISTRY_DIGEST_WIDTH;
        let ids = verifiedIds.get(path);
        if (!ids) {
          const sorted = rules.map((rule) => rule.id).sort();
          const digest = Buffer.from(routeIdsDigest(sorted), "hex").toString("base64url");
          if (digests.slice(offset, offset + REGISTRY_DIGEST_WIDTH) !== digest) continue;
          ids = new Set(sorted);
          verifiedIds.set(path, ids);
        }
        if (ids.has(id)) return true;
      }
      return false;
    },
    async read(path) {
      return readSync(path);
    },
  };
  if (!bundledRegistries && import.meta.url.startsWith("file:")) {
    verdictReaders.set(data, (ecosystem) => {
      const path = `registry/${ecosystem}.json`;
      const rules = readPackedIndex(fileURLToPath(new URL(`./registry-index/${ecosystem}.json`, import.meta.url)), () =>
        findPackageFileSync(path, import.meta.url),
      );
      if (rules) indexedIds.set(path, rules);
      return rules;
    });
  }
  return data;
}

/** Active data served from a verified bundle's files. */
function dataFromBundle(
  source: "cache" | "pinned",
  { bundle, signer }: VerifiedDataBundle,
  warnings: string[],
): ActiveData {
  // Bundles can contain packages outside the usual PURL routes (e.g. Android Maven).
  const owners = new Map<string, Set<string>>();
  for (const file of Object.values(bundle.files)) {
    if (typeof file.ecosystem !== "string" || !Array.isArray(file.rules)) continue;
    for (const rule of file.rules) {
      if (!isObject(rule) || typeof rule.purl !== "string") continue;
      const registries = owners.get(rule.purl) ?? new Set<string>();
      registries.add(file.ecosystem);
      owners.set(rule.purl, registries);
    }
  }
  const readSync = (path: string): unknown => {
    const content = bundle.files[path];
    // A historical full bundle predates later registries. Keep the pin exact by serving an empty registry.
    const later = LATER_REGISTRIES[path];
    if (!content && later && !bundle.manifest.ecosystem)
      return { schemaVersion: "ebb.registry.v2", ecosystem: later.ecosystem, rules: [] };
    if (!content) throw new DataBundleError(`The data bundle has no ${path}.`);
    return content;
  };
  const sequence =
    bundle.manifest.schemaVersion === DATA_BUNDLE_V2_SCHEMA_VERSION ? bundle.manifest.sequence : undefined;
  return {
    info: {
      source,
      version: bundle.manifest.version,
      createdAt: bundle.manifest.createdAt,
      contentDigest: bundle.manifest.contentDigest,
      reviewedThrough: reviewedThrough(Object.values(bundle.files)),
      signer,
      warnings,
    },
    ...(sequence === undefined ? {} : { sequence }),
    registryOwners(identity) {
      const registries = owners.get(identity);
      return registries && [...registries];
    },
    readSync,
    async read(path) {
      return readSync(path);
    },
  };
}

/** Reads and verifies the cached bundle for a pinned version, or throws {@link DataPinError}. */
function loadPinnedBundle(pin: string, cache: string, options: DataSourceOptions): VerifiedDataBundle {
  const directory = cachedBundleDirectory(cache, pin);
  let bytes: Buffer;
  let signature: string;
  try {
    bytes = readFileSync(join(directory, BUNDLE_FILE));
    signature = readFileSync(join(directory, SIGNATURE_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new DataPinError(`Lifecycle data ${pin} is pinned but is not in ${cache}.`, false, true);
    }
    throw error;
  }
  try {
    return verifyDataBundle(bytes, signature, options);
  } catch (error) {
    if (error instanceof DataBundleError)
      throw new DataPinError(`Lifecycle data ${pin} is pinned but cannot be used: ${error.message}`);
    throw error;
  }
}

/** Loads exactly the pinned data, or throws {@link DataPinError} saying how to get it. */
function pinnedData(pin: string, cache: string, ebbVersion: string, options: DataSourceOptions): ActiveData {
  if (pin === "bundled") return bundledData([], ebbVersion);
  if (!/^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/.test(pin)) {
    throw new DataPinError(`"${pin}" is not a data version. Use a version such as 2026.10.01, or "bundled".`, true);
  }
  const verified = loadPinnedBundle(pin, cache, options);
  const { bundle } = verified;
  if (bundle.manifest.version !== pin)
    throw new DataPinError(
      `Lifecycle data ${pin} is pinned but the stored bundle says it is version ${bundle.manifest.version}.`,
    );
  return dataFromBundle("pinned", verified, []);
}

/** The version the cache marks active, or undefined (with a warning when the marker is unusable). */
function readActiveVersion(cache: string, warnings: string[]): string | undefined {
  try {
    const active = JSON.parse(readFileSync(join(cache, "data", ACTIVE_FILE), "utf8")) as unknown;
    const version = isObject(active) && typeof active.version === "string" ? active.version : undefined;
    if (!version || !/^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/.test(version)) {
      warnings.push(`Ignoring downloaded lifecycle data: ${ACTIVE_FILE} does not name a valid version.`);
      return undefined;
    }
    return version;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      warnings.push(`Ignoring downloaded lifecycle data: ${ACTIVE_FILE} is unreadable.`);
    return undefined;
  }
}

/** The downloaded bundle when it verifies and is newer than the bundled data; otherwise the bundled data, saying why. */
function cachedData(
  activeVersion: string,
  cache: string,
  ebbVersion: string,
  options: DataSourceOptions,
  warnings: string[],
): ActiveData {
  const directory = cachedBundleDirectory(cache, activeVersion);
  try {
    const bytes = readFileSync(join(directory, BUNDLE_FILE));
    const signature = readFileSync(join(directory, SIGNATURE_FILE), "utf8");
    const verified = verifyDataBundle(bytes, signature, options);
    const bundled = bundledData([], ebbVersion);
    if (verified.bundle.manifest.createdAt.slice(0, 10) <= bundled.info.reviewedThrough) {
      return bundledData(
        [
          `Downloaded lifecycle data ${verified.bundle.manifest.version} is not newer than the data bundled with Ebb ${ebbVersion}; using the bundled data.`,
        ],
        ebbVersion,
      );
    }
    return dataFromBundle("cache", verified, warnings);
  } catch (error) {
    const reason =
      error instanceof DataBundleError
        ? error.message
        : (error as NodeJS.ErrnoException).code === "ENOENT"
          ? "its files are missing"
          : `it could not be read (${(error as Error).message})`;
    warnings.push(
      `Ignoring downloaded lifecycle data ${activeVersion}: ${reason} Using the data bundled with Ebb ${ebbVersion}.`,
    );
    return bundledData(warnings, ebbVersion);
  }
}

/**
 * Chooses the data a scan uses. Downloaded data is used only when it verifies completely and is newer than the
 * data bundled with this release; in every other case the bundled data is used and the reason is reported in
 * `info.warnings`. Reads only local files: this function and everything it calls is offline.
 *
 * Resolution is synchronous so {@link check} can share the same active set without becoming async. The Promise
 * form {@link resolveActiveData} / {@link getActiveData} wraps the same result.
 */
export function resolveActiveDataSync(options: DataSourceOptions = {}): ActiveData {
  const effectiveOptions = { ...configured, ...options };
  const ebbVersion = effectiveOptions.ebbVersion ?? VERSION;
  const cache = effectiveOptions.cacheDirectory ?? defaultCacheDirectory();
  const warnings: string[] = [];

  if (effectiveOptions.pinnedVersion !== undefined)
    return pinnedData(effectiveOptions.pinnedVersion, cache, ebbVersion, effectiveOptions);

  const activeVersion = readActiveVersion(cache, warnings);
  if (!activeVersion) return bundledData(warnings, ebbVersion);

  return cachedData(activeVersion, cache, ebbVersion, effectiveOptions, warnings);
}

/** Async wrapper around {@link resolveActiveDataSync}; kept for callers that already await. */
export async function resolveActiveData(options: DataSourceOptions = {}): Promise<ActiveData> {
  return resolveActiveDataSync(options);
}

/** @internal Route formatting only consults bundled data that the current check read. */
export function hasLoadedBundledRule(id: string): boolean {
  return activeSync?.hasBundledRule?.(id) ?? false;
}

let activeSync: ActiveData | undefined;
let configured: DataSourceOptions = {};

/**
 * The data for this process, resolved once with the options set by {@link configureActiveData}.
 * Synchronous so `check` can index the same ruleset lookup uses, without network and without becoming async.
 */
export function getActiveDataSync(): ActiveData {
  activeSync ??= resolveActiveDataSync(configured);
  return activeSync;
}

/**
 * The data for this process, resolved once with the options set by {@link configureActiveData}.
 * Async so pin and verification failures reject the promise instead of throwing synchronously.
 * @deprecated Import from `@velella/ebb` instead; subpath imports will be removed in 1.0.
 */
export async function getActiveData(): Promise<ActiveData> {
  return getActiveDataSync();
}

/** Sets how this process resolves data (the cache directory, a pinned version) and forgets what was resolved. */
export function configureActiveData(options: DataSourceOptions = {}): void {
  configured = options;
  activeSync = undefined;
  clearRegistryCache();
  clearLoadedEcosystems();
}

/** Reads one data file such as `registry/npm.json` from the active data. */
export async function loadDataFile(path: string): Promise<unknown> {
  return getActiveDataSync().readSync(path);
}

/** Synchronous form of {@link loadDataFile}. */
export function loadDataFileSync(path: string): unknown {
  return getActiveDataSync().readSync(path);
}
