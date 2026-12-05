import { access, constants, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { dirname, join } from "node:path";

import { withCacheLock } from "./cache-lock.js";
import {
  BUNDLED_ECOSYSTEMS,
  checkRollbackGuard,
  DATA_BUNDLE_V2_SCHEMA_VERSION,
  DataBundleError,
  type RollbackCheckTarget,
} from "./data-bundle.js";
import { extendsReleaseLog, ReleaseLogError, verifyReleaseLog } from "./data-release-log.js";
import { DataSignatureError } from "./data-signature.js";
import {
  ACTIVE_FILE,
  BUNDLE_FILE,
  cachedBundleDirectory,
  defaultCacheDirectory,
  resolveActiveData,
  SIGNATURE_FILE,
  verifyDataArtifact,
  verifyDataBundle,
} from "./data-source.js";
import type { DataSourceOptions, VerifiedDataBundle } from "./data-source.js";
import { type EbbErrorCode, EbbError } from "./errors.js";
import { parseWithinWindow } from "./upcoming.js";

export const DATA_UPDATE_SCHEMA_VERSION = "ebb.data-update.v1" as const;
export { ReleaseLogError } from "./data-release-log.js";
export { CacheLockError, cacheLockPath } from "./cache-lock.js";

/** Where releases are listed. `EBB_DATA_URL` points this at a mirror or, in tests, a local server. */
export const DEFAULT_RELEASES_URL = "https://api.github.com/repos/velella-sh/ebb/releases?per_page=30";

export const PREVIOUS_FILE = "previous.json";
export const RELEASES_ETAG_FILE = "releases-etag.txt";

const MAXIMUM_BUNDLE_BYTES = 20 * 1024 * 1024;
const MAXIMUM_SIGNATURE_BYTES = 1024 * 1024;
const MAXIMUM_LISTING_BYTES = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const KEEP_VERSIONS = 3;
const RELEASE_LOG_FILE = "release-log.jsonl";
const RELEASE_LOG_SIGNATURE_FILE = `${RELEASE_LOG_FILE}.sigstore.json`;
const VERIFIED_RELEASE_LOG_FILE = "release-log.verified.json";
const TAG_PATTERN = /^data-v(\d{4}\.\d{2}\.\d{2}(?:\.\d+)?(?:-[a-zA-Z0-9.]+)?)$/;

export class DataUpdateError extends EbbError {
  readonly suggestedStep?: string | undefined;

  constructor(message: string, code: EbbErrorCode = "data-update-failed", suggestedStep?: string | undefined) {
    const fullMessage = suggestedStep ? `${message} Suggested next step: ${suggestedStep}` : message;
    super(code, fullMessage);
    this.name = "DataUpdateError";
    this.suggestedStep = suggestedStep;
  }
}

export interface DataUpdateResult {
  schemaVersion: typeof DATA_UPDATE_SCHEMA_VERSION;
  status: "updated" | "up-to-date" | "downloaded" | "rolled-back" | "update-available";
  /** The data that was active before: its source and version. */
  from: { source: string; version: string };
  /** The data active now (or candidate version if checking). */
  to: { source: string; version: string };
  createdAt: string | null;
  contentDigest: string | null;
  signer: { identity: string; issuer: string } | null;
  /** Rules per registry, before and after, for what changed. */
  rules: Record<string, { before: number | null; after: number }>;
  /** Summary of rule counts before and after the update. */
  summary?: {
    totalBefore: number;
    totalAfter: number;
    delta: number;
  };
  cacheDirectory: string;
  /** True when update was skipped due to --if-older-than window. */
  skipped?: boolean | undefined;
}

export interface DataUpdateOptions extends DataSourceOptions {
  /**
   * Download this exact bundle version (to pin it) instead of the newest. The download is stored beside the others
   * and is not made the active data, so fetching an older version never rolls back what other commands use.
   */
  version?: string | undefined;
  releasesUrl?: string | undefined;
  /** Accept a bundle older than the active data. Never the default: a replayed old bundle is a rollback. */
  allowDowngrade?: boolean | undefined;
  /** Release channel: "stable" (default) or "next" (includes pre-releases). */
  channel?: "stable" | "next" | undefined;
  /** Check if an update is available without downloading or applying it. */
  check?: boolean | undefined;
  fetch?: typeof fetch | undefined;
  /** Update from a local bundle file instead of downloading from the network. */
  from?: string | undefined;
  /** Explicit path to the bundle signature file (used with `from`). Defaults to `<from>.sigstore.json`. */
  signature?: string | undefined;
  /** Run in offline mode; blocks network requests. */
  offline?: boolean | undefined;
  /** Skip checking network when cached data is newer than this window (e.g. "30d", "1w"). */
  ifOlderThan?: string | number | undefined;
  /** Maximum wait time in milliseconds to acquire the cache lock. */
  lockTimeoutMs?: number | undefined;
}

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}
/** The newest release the listing offers that carries a bundle and its signature. */
type LatestRelease = {
  version: string;
  bundleUrl: string;
  signatureUrl: string;
  releaseLogUrl?: string | undefined;
  releaseLogSignatureUrl?: string | undefined;
};

interface Release {
  tag_name: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: ReleaseAsset[];
}

/** Numeric ordering of bundle versions such as 2026.10.16 and 2026.10.16.2, with prerelease support. */
export function compareBundleVersions(left: string, right: string): number {
  const parts = (version: string) => {
    const [numPart, prePart] = version.split("-");
    const nums = numPart!.split(".").map(Number);
    return { nums, pre: prePart ?? null };
  };
  const a = parts(left);
  const b = parts(right);
  for (let index = 0; index < Math.max(a.nums.length, b.nums.length); index++) {
    const difference = (a.nums[index] ?? 0) - (b.nums[index] ?? 0);
    if (difference !== 0) return difference;
  }
  if (a.pre === null && b.pre !== null) return 1; // stable is newer than prerelease of same version
  if (a.pre !== null && b.pre === null) return -1;
  if (a.pre !== null && b.pre !== null) return a.pre.localeCompare(b.pre);
  return 0;
}

function assertSafeUrl(url: string, what: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new DataUpdateError(`${what} is not a valid URL: ${url}`);
  }
  const loopback = ["127.0.0.1", "[::1]", "localhost"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) {
    throw new DataUpdateError(`${what} must use https (plain http is allowed only for localhost): ${url}`);
  }
  return parsed;
}

function classifyAndThrowNetworkError(error: unknown, what: string): never {
  const err = (error ?? {}) as {
    message?: string;
    code?: string;
    cause?: { code?: string; message?: string };
  };
  const code = (err.code ?? err.cause?.code ?? "").toUpperCase();
  const rawDetails = (err.message ?? "") + (err.cause?.message ? ` (${err.cause.message})` : "");
  const msg = `${err.message ?? ""} ${err.cause?.message ?? ""}`.toLowerCase();

  // Rate limited
  if (msg.includes("429") || msg.includes("rate limit")) {
    throw new DataUpdateError(
      `Could not download ${what}: HTTP 429 rate limit exceeded. ${rawDetails}`,
      "rate-limited",
      "Wait before retrying, configure a GitHub token, or use a custom mirror with EBB_RELEASES_URL.",
    );
  }

  // DNS failure
  if (
    code === "ENOTFOUND" ||
    code === "EAI_AGAIN" ||
    msg.includes("getaddrinfo") ||
    msg.includes("enotfound") ||
    msg.includes("eai_again") ||
    msg.includes("dns")
  ) {
    throw new DataUpdateError(
      `Could not download ${what}: DNS resolution failed (${code || "ENOTFOUND"}). ${rawDetails}`,
      "dns-failure",
      "Check your DNS settings, verify the hostname in EBB_RELEASES_URL or EBB_DATA_URL, or use a local mirror.",
    );
  }

  // Proxy error
  if (
    (code === "ECONNRESET" && msg.includes("proxy")) ||
    code === "EPROXY" ||
    msg.includes("proxy") ||
    msg.includes("407")
  ) {
    throw new DataUpdateError(
      `Could not download ${what}: Proxy error encountered. ${rawDetails}`,
      "proxy-error",
      "Verify your HTTP_PROXY, HTTPS_PROXY, or ALL_PROXY configuration and credentials.",
    );
  }

  // No network (connection refused, network unreachable, timeout, or general network error)
  throw new DataUpdateError(
    `Could not download ${what}: Network is unreachable or connection failed (${code || "no-network"}). ${rawDetails}`,
    "no-network",
    "Check your internet connection or use 'ebb update --from <bundle>' for air-gapped updates.",
  );
}

interface DownloadResult {
  bytes: Uint8Array;
  status: number;
  headers: Headers;
}

async function download(
  url: string,
  limit: number,
  what: string,
  request: typeof fetch,
  extraHeaders?: Record<string, string>,
): Promise<DownloadResult> {
  assertSafeUrl(url, what);
  let response: Response | undefined;
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await request(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          "user-agent": "ebb-data-update",
          accept: "application/octet-stream, application/json",
          ...extraHeaders,
        },
      });
      if (response.status === 429) {
        throw new DataUpdateError(
          `Could not download ${what}: HTTP 429 rate limit exceeded.`,
          "rate-limited",
          "Wait before retrying, configure a GitHub token, or use a custom mirror with EBB_RELEASES_URL.",
        );
      }
      if (response.status === 407) {
        throw new DataUpdateError(
          `Could not download ${what}: HTTP 407 Proxy Authentication Required.`,
          "proxy-error",
          "Verify your HTTP_PROXY, HTTPS_PROXY, or ALL_PROXY configuration and credentials.",
        );
      }
      if (response.status === 304) {
        return { bytes: new Uint8Array(), status: 304, headers: response.headers };
      }
      if (response.status >= 500 && attempt === 0) {
        continue;
      }
      break;
    } catch (error) {
      if (error instanceof DataUpdateError) throw error;
      lastError = error;
      if (attempt === 0) {
        continue;
      }
    }
  }

  if (!response) {
    classifyAndThrowNetworkError(lastError, what);
  }

  if (!response.ok) throw new DataUpdateError(`Could not download ${what}: HTTP ${response.status}.`);
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > limit) throw new DataUpdateError(`${what} is larger than the ${limit}-byte limit.`);
  const chunks: Uint8Array[] = [];
  let received = 0;
  for await (const chunk of response.body ?? []) {
    received += chunk.length;
    if (received > limit) throw new DataUpdateError(`${what} is larger than the ${limit}-byte limit.`);
    chunks.push(chunk);
  }
  return { bytes: Buffer.concat(chunks), status: response.status, headers: response.headers };
}

/** The newest `data-v…` release that has both a bundle and its signature. */
export function latestDataRelease(
  releases: Release[],
  only?: string,
  channel: "stable" | "next" = "stable",
): LatestRelease | undefined {
  let best: LatestRelease | undefined;
  for (const release of releases) {
    const version = TAG_PATTERN.exec(release.tag_name)?.[1];
    if (!version || release.draft || (only !== undefined && version !== only)) continue;
    const isPrerelease = Boolean(release.prerelease || version.includes("-"));
    if (channel === "stable" && isPrerelease) continue;
    const bundle = release.assets?.find((asset) => asset.name === `ebb-data-${version}.json`);
    const signature = release.assets?.find((asset) => asset.name === `ebb-data-${version}.json.sigstore.json`);
    if (!bundle || !signature) continue;
    const releaseLog = release.assets?.find((asset) => asset.name === RELEASE_LOG_FILE);
    const releaseLogSignature = release.assets?.find((asset) => asset.name === RELEASE_LOG_SIGNATURE_FILE);
    if (!best || compareBundleVersions(version, best.version) > 0) {
      best = {
        version,
        bundleUrl: bundle.browser_download_url,
        signatureUrl: signature.browser_download_url,
        releaseLogUrl: releaseLog?.browser_download_url,
        ...(releaseLogSignature ? { releaseLogSignatureUrl: releaseLogSignature.browser_download_url } : {}),
      };
    }
  }
  return best;
}

const isRuleRegistryPath = (path: string): boolean => !path.endsWith("-shas.json");

function rulesByRegistry(files: Record<string, Record<string, unknown>>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => isRuleRegistryPath(path))
      .map(([path, content]) => [
        path.replace(/^registry\//, "").replace(/\.json$/, ""),
        Array.isArray(content.rules) ? content.rules.length : 0,
      ]),
  );
}

function computeRuleDeltaSummary(rules: DataUpdateResult["rules"]): {
  totalBefore: number;
  totalAfter: number;
  delta: number;
} {
  let totalBefore = 0;
  let totalAfter = 0;
  for (const info of Object.values(rules)) {
    if (info.before !== null) totalBefore += info.before;
    totalAfter += info.after;
  }
  return { totalBefore, totalAfter, delta: totalAfter - totalBefore };
}

export async function writeAtomically(path: string, content: string | Uint8Array): Promise<void> {
  const temporary = `${path}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await writeFile(temporary, content);
    await rename(temporary, path);
  } catch (error) {
    try {
      await rm(temporary, { force: true });
    } catch {
      // ignore
    }
    throw error;
  }
}

async function assertCacheWritable(cache: string): Promise<void> {
  let target = join(cache, "data");
  while (target && target !== dirname(target)) {
    try {
      await access(target, constants.W_OK);
      return;
    } catch (err: unknown) {
      const error = err as NodeJS.ErrnoException;
      if (error?.code === "ENOENT") {
        target = dirname(target);
        continue;
      }
      if (error?.code === "EACCES" || error?.code === "EROFS" || error?.code === "EPERM") {
        throw new DataUpdateError(
          `Cache directory "${cache}" is read-only. Cannot write updates to this directory.`,
          "cache-read-only",
        );
      }
      throw error;
    }
  }
}

async function prune(cache: string, keep: string): Promise<void> {
  const entries = (await readdir(join(cache, "data"), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && /^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?$/.test(entry.name))
    .map((entry) => entry.name);
  const stale = entries
    .filter((name) => name !== keep)
    .sort(compareBundleVersions)
    .reverse()
    .slice(KEEP_VERSIONS - 1);
  await Promise.all(stale.map((name) => rm(join(cache, "data", name), { recursive: true, force: true })));
}

type ActiveData = Awaited<ReturnType<typeof resolveActiveData>>;
type ActiveInfo = ActiveData["info"];
type UpdateStamp = Pick<DataUpdateResult, "createdAt" | "contentDigest" | "signer">;

/** Everything the update decided once the bundle is verified, before anything is written. */
interface PendingUpdate {
  before: ActiveData;
  bytes: Uint8Array;
  signature: string;
  bundle: VerifiedDataBundle["bundle"];
  signer: DataUpdateResult["signer"];
  rules: DataUpdateResult["rules"];
  cache: string;
  releaseLog?: AuthenticatedReleaseLog | undefined;
  releasesEtag?: string | undefined;
}

function describeSource(info: { source: string; version: string }): { source: string; version: string } {
  return { source: info.source, version: info.version };
}

async function extractRegistryFiles(data: ActiveData): Promise<Record<string, Record<string, unknown>>> {
  const result: Record<string, Record<string, unknown>> = {};
  for (const eco of BUNDLED_ECOSYSTEMS) {
    const path = `registry/${eco}.json`;
    try {
      result[path] = (await data.read(path)) as Record<string, unknown>;
    } catch {
      // Not in this dataset
    }
  }
  return result;
}

/** Replaces the bundle directory with the verified files, all at once: a half-written bundle is never left behind. */
async function stageBundle(directory: string, bytes: Uint8Array, signature: string): Promise<void> {
  const staging = `${directory}.${process.pid}.${Date.now()}.new`;
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  try {
    await writeFile(join(staging, BUNDLE_FILE), bytes);
    await writeFile(join(staging, SIGNATURE_FILE), signature);
    await rm(directory, { recursive: true, force: true });
    await rename(staging, directory);
  } catch (error) {
    try {
      await rm(staging, { recursive: true, force: true });
    } catch {
      // ignore
    }
    throw error;
  }
}

type FindReleaseResult = { release: LatestRelease; etag?: string | undefined } | { notModified: true };

/** The newest release the listing offers (or the exact one asked for); its absence is an error. */
async function findLatestRelease(
  releasesUrl: string,
  version: string | undefined,
  request: typeof fetch,
  channel: "stable" | "next" = "stable",
  etag?: string | undefined,
): Promise<FindReleaseResult> {
  const headers = etag ? { "if-none-match": etag } : undefined;
  const dl = await download(releasesUrl, MAXIMUM_LISTING_BYTES, "the release list", request, headers);
  if (dl.status === 304) {
    return { notModified: true };
  }
  let releases: Release[];
  try {
    const parsed: unknown = JSON.parse(Buffer.from(dl.bytes).toString("utf8"));
    if (!Array.isArray(parsed)) throw new DataUpdateError("The release list is not valid JSON.");
    releases = parsed as Release[];
  } catch (err) {
    if (err instanceof DataUpdateError) throw err;
    throw new DataUpdateError("The release list is not valid JSON.");
  }
  const latest = latestDataRelease(releases, version, channel);
  if (!latest)
    throw new DataUpdateError(
      version ? `No signed data release ${version} was found.` : "No signed data release was found.",
    );
  const newEtag = dl.headers.get("etag") ?? undefined;
  return { release: latest, etag: newEtag };
}

/** Checks the signature and the signed version. Any failure refuses the whole download. */
function verifyRelease(
  latest: LatestRelease,
  bytes: Uint8Array,
  signature: string,
  options: DataUpdateOptions,
): VerifiedDataBundle {
  let verified: VerifiedDataBundle;
  try {
    verified = verifyDataBundle(bytes, signature, options);
  } catch (error) {
    if (error instanceof DataBundleError)
      throw new DataUpdateError(`Refusing data bundle ${latest.version}: ${error.message}`);
    throw error;
  }
  if (verified.bundle.manifest.version !== latest.version) {
    throw new DataUpdateError(
      `Refusing data bundle ${latest.version}: the signed bundle says it is version ${verified.bundle.manifest.version}.`,
    );
  }
  return verified;
}

/** Rules per registry before and after the update, for what changed. */
async function ruleChanges(
  before: ActiveData,
  files: VerifiedDataBundle["bundle"]["files"],
): Promise<DataUpdateResult["rules"]> {
  const rulesBefore = rulesByRegistry(
    Object.fromEntries(
      await Promise.all(
        Object.keys(files)
          .filter(isRuleRegistryPath)
          .map(async (path) => [path, (await before.read(path)) as Record<string, unknown>]),
      ),
    ),
  );
  return Object.fromEntries(
    Object.entries(rulesByRegistry(files)).map(([name, after]) => [name, { before: rulesBefore[name] ?? null, after }]),
  );
}

function upToDateResult(
  current: ActiveInfo,
  rules: DataUpdateResult["rules"],
  cache: string,
  stamp: UpdateStamp,
): DataUpdateResult {
  return {
    schemaVersion: DATA_UPDATE_SCHEMA_VERSION,
    status: "up-to-date",
    from: describeSource(current),
    to: describeSource(current),
    createdAt: stamp.createdAt,
    contentDigest: stamp.contentDigest,
    signer: stamp.signer,
    rules,
    summary: computeRuleDeltaSummary(rules),
    cacheDirectory: cache,
  };
}

/** Refuses a bundle older than the active data unless the user explicitly allowed a downgrade. */
function assertNotRollback(
  current: ActiveData,
  manifest: RollbackCheckTarget,
  allowDowngrade: boolean | undefined,
): void {
  if (current.info.source !== "cache" || allowDowngrade) return;

  const check = checkRollbackGuard(
    { version: current.info.version, createdAt: current.info.createdAt, sequence: current.sequence },
    manifest,
  );
  if (check.isRollback) {
    throw new DataUpdateError(
      `Refusing data bundle ${manifest.version}: ${check.reason} A replayed older bundle would roll the rules back.`,
    );
  }
}

interface AuthenticatedReleaseLog {
  text: string;
  signature: string;
}

function authenticateReleaseLog(
  bytes: Uint8Array,
  signature: string,
  options: DataSourceOptions,
): AuthenticatedReleaseLog {
  try {
    verifyDataArtifact(bytes, signature, options);
  } catch (error) {
    if (error instanceof DataSignatureError)
      throw new ReleaseLogError(`Could not authenticate release log: ${error.message}`);
    throw error;
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new ReleaseLogError("The authenticated release log is not valid UTF-8.");
  }
  verifyReleaseLog(text);
  return { text, signature };
}

async function readOptionalFile(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function assertHistoryContinues(cache: string, incoming: AuthenticatedReleaseLog, options: DataSourceOptions) {
  const path = join(cache, "data", VERIFIED_RELEASE_LOG_FILE);
  const bytes = await readOptionalFile(path);
  if (!bytes) return;

  let previous: Partial<AuthenticatedReleaseLog> | null;
  try {
    previous = JSON.parse(bytes.toString("utf8")) as Partial<AuthenticatedReleaseLog> | null;
  } catch {
    throw new ReleaseLogError("The cached verified release log record is not valid JSON.");
  }
  if (typeof previous?.text !== "string" || typeof previous.signature !== "string") {
    throw new ReleaseLogError("The cached verified release log record is incomplete.");
  }

  const verified = authenticateReleaseLog(Buffer.from(previous.text), previous.signature, options);
  if (!extendsReleaseLog(verified.text, incoming.text)) {
    throw new ReleaseLogError("The authenticated release log does not extend the verified cached release log.");
  }
}

async function writeVerifiedHistory(cache: string, history: AuthenticatedReleaseLog): Promise<void> {
  const data = join(cache, "data");
  // Keep the readable log for existing CLI consumers. Only the atomic authenticated pair is a trust baseline.
  await writeAtomically(join(data, RELEASE_LOG_FILE), history.text);
  await writeAtomically(join(data, VERIFIED_RELEASE_LOG_FILE), JSON.stringify(history));
}

/** Decides what the verified bundle changes on disk, and reports it. An unchanged bundle can still refresh its verified history. */
async function applyUpdate(pending: PendingUpdate, options: DataUpdateOptions): Promise<DataUpdateResult> {
  const { bytes, signature, bundle, signer, rules, cache, releasesEtag, releaseLog } = pending;
  await assertCacheWritable(cache);

  try {
    return await withCacheLock(
      cache,
      async () => {
        const currentBefore = await resolveActiveData(options);
        const current = currentBefore.info;
        const { schemaVersion, version, createdAt, contentDigest } = bundle.manifest;
        const sequence = schemaVersion === DATA_BUNDLE_V2_SCHEMA_VERSION ? bundle.manifest.sequence : undefined;
        const directory = cachedBundleDirectory(cache, version);
        const summary = computeRuleDeltaSummary(rules);
        if (releaseLog) await assertHistoryContinues(cache, releaseLog, options);

        if (
          current.source === "cache" &&
          current.contentDigest === contentDigest &&
          (options.version !== undefined || sequence === undefined || sequence === currentBefore.sequence)
        ) {
          if (releaseLog) await writeVerifiedHistory(cache, releaseLog);
          if (releasesEtag) {
            try {
              await writeAtomically(join(cache, "data", RELEASES_ETAG_FILE), `${releasesEtag}\n`);
            } catch {
              // ignore
            }
          }
          return upToDateResult(current, rules, cache, {
            createdAt: current.createdAt,
            contentDigest: current.contentDigest,
            signer: current.signer,
          });
        }
        if (options.version !== undefined) {
          await stageBundle(directory, bytes, signature);
          if (releasesEtag) {
            try {
              await writeAtomically(join(cache, "data", RELEASES_ETAG_FILE), `${releasesEtag}\n`);
            } catch {
              // ignore
            }
          }
          return {
            schemaVersion: DATA_UPDATE_SCHEMA_VERSION,
            status: "downloaded",
            from: describeSource(current),
            to: { source: "pinned", version },
            createdAt: bundle.manifest.createdAt,
            contentDigest: bundle.manifest.contentDigest,
            signer,
            rules,
            summary,
            cacheDirectory: cache,
          };
        }
        // The installed release already carries data at least this new, and a download that is not newer is never used.
        if (current.source === "bundled" && bundle.manifest.createdAt.slice(0, 10) <= current.reviewedThrough) {
          if (releasesEtag) {
            try {
              await writeAtomically(join(cache, "data", RELEASES_ETAG_FILE), `${releasesEtag}\n`);
            } catch {
              // ignore
            }
          }
          return upToDateResult(current, rules, cache, { createdAt: null, contentDigest: null, signer: null });
        }
        assertNotRollback(currentBefore, { version, createdAt, sequence }, options.allowDowngrade);

        // Preserve previous active version before switching
        if (current.source === "cache" && current.version !== version) {
          try {
            await writeAtomically(
              join(cache, "data", PREVIOUS_FILE),
              `${JSON.stringify({ version: current.version })}\n`,
            );
          } catch {
            // directory might not be created yet, will be staged below
          }
        }

        await stageBundle(directory, bytes, signature);
        if (releaseLog) await writeVerifiedHistory(cache, releaseLog);
        await writeAtomically(join(cache, "data", ACTIVE_FILE), `${JSON.stringify({ version })}\n`);
        if (releasesEtag) {
          try {
            await writeAtomically(join(cache, "data", RELEASES_ETAG_FILE), `${releasesEtag}\n`);
          } catch {
            // ignore
          }
        }
        await prune(cache, version);

        const after = await resolveActiveData(options);
        return {
          schemaVersion: DATA_UPDATE_SCHEMA_VERSION,
          status: "updated",
          from: describeSource(current),
          to: describeSource(after.info),
          createdAt: after.info.createdAt,
          contentDigest: after.info.contentDigest,
          signer: after.info.signer ?? signer,
          rules,
          summary,
          cacheDirectory: cache,
        };
      },
      { timeoutMs: options.lockTimeoutMs },
    );
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error?.code === "EACCES" || error?.code === "EROFS" || error?.code === "EPERM") {
      throw new DataUpdateError(
        `Cache directory "${cache}" is read-only. Cannot write updates to this directory.`,
        "cache-read-only",
      );
    }
    throw err;
  }
}

/**
 * Downloads the newest signed data bundle into the user cache. This is the only place Ebb uses the network,
 * and it runs only when the user asks. The download is verified completely before anything is written; the cache
 * pointer changes last, atomically, so an interrupted or refused update leaves the previous data in place.
 */
export async function update(options: DataUpdateOptions = {}): Promise<DataUpdateResult> {
  const request = options.fetch ?? fetch;
  if (!options.fetch && typeof http.setGlobalProxyFromEnv === "function") http.setGlobalProxyFromEnv();
  const cache = options.cacheDirectory ?? defaultCacheDirectory();
  const releasesUrl =
    options.releasesUrl ?? process.env.EBB_RELEASES_URL ?? process.env.EBB_DATA_URL ?? DEFAULT_RELEASES_URL;

  const isOffline = process.env.EBB_OFFLINE === "1" || options.offline === true;
  if (isOffline && !options.from) {
    throw new DataUpdateError(
      "Cannot update data: Ebb is running in offline mode (EBB_OFFLINE=1). Network requests are disabled.",
      "offline",
      "Unset EBB_OFFLINE or remove the --offline flag, or update from a local file using --from <bundle>.",
    );
  }

  if (options.version !== undefined && !/^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?(?:-[a-zA-Z0-9.]+)?$/.test(options.version)) {
    throw new DataUpdateError(
      `"${options.version}" is not a data version. Use a version such as 2026.10.01.`,
      "invalid-data-version",
    );
  }
  const { pinnedVersion: _ignored, ...sourceOptions } = options;
  const before = await resolveActiveData(sourceOptions);

  if (options.ifOlderThan !== undefined) {
    const now = new Date();
    const parsedWindow = parseWithinWindow(options.ifOlderThan, now.toISOString().slice(0, 10));
    if (before.info.source === "cache") {
      const since = Date.parse(before.info.createdAt ?? `${before.info.reviewedThrough}T00:00:00Z`);
      const ageDays = Number.isNaN(since)
        ? 0
        : Math.max(0, Math.floor((now.getTime() - since) / (24 * 60 * 60 * 1000)));
      if (ageDays <= parsedWindow.days) {
        const rules = await ruleChanges(before, {});
        const result = upToDateResult(before.info, rules, cache, {
          createdAt: before.info.createdAt,
          contentDigest: before.info.contentDigest,
          signer: before.info.signer,
        });
        result.skipped = true;
        return result;
      }
    }
  }

  if (options.from) {
    const bundlePath = options.from;
    let bytes: Uint8Array;
    try {
      bytes = await readFile(bundlePath);
    } catch (err) {
      throw new DataUpdateError(`Could not read bundle file at "${bundlePath}": ${(err as Error).message}`);
    }

    const signaturePath = options.signature ?? `${bundlePath}.sigstore.json`;
    let signature: string;
    try {
      signature = await readFile(signaturePath, "utf8");
    } catch (err) {
      throw new DataUpdateError(
        `Could not read signature file at "${signaturePath}": ${(err as Error).message}. Signature file must be present alongside the bundle.`,
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(Buffer.from(bytes).toString("utf8"));
    } catch {
      throw new DataUpdateError(`The bundle file at "${bundlePath}" is not valid JSON.`);
    }

    const manifest = (parsed.manifest ?? {}) as { version?: string };
    if (!manifest.version || !/^\d{4}\.\d{2}\.\d{2}(?:\.\d+)?(?:-[a-zA-Z0-9.]+)?$/.test(manifest.version)) {
      throw new DataUpdateError(`The bundle at "${bundlePath}" does not specify a valid version in its manifest.`);
    }
    const version = manifest.version;

    const verified = verifyRelease(
      { version, bundleUrl: bundlePath, signatureUrl: signaturePath },
      bytes,
      signature,
      options,
    );

    let releaseLog: AuthenticatedReleaseLog | undefined;
    if (options.version === undefined) {
      const [log, logSignature] = await Promise.all([
        readOptionalFile(join(dirname(bundlePath), RELEASE_LOG_FILE)),
        readOptionalFile(join(dirname(bundlePath), RELEASE_LOG_SIGNATURE_FILE)),
      ]);
      if (log && logSignature) releaseLog = authenticateReleaseLog(log, logSignature.toString("utf8"), options);
    }

    return applyUpdate(
      {
        before,
        bytes,
        signature,
        bundle: verified.bundle,
        signer: verified.signer,
        rules: await ruleChanges(before, verified.bundle.files),
        cache,
        releaseLog,
      },
      options,
    );
  }

  const etagPath = join(cache, "data", RELEASES_ETAG_FILE);
  let cachedEtag: string | undefined;
  try {
    const raw = await readFile(etagPath, "utf8");
    if (raw.trim()) cachedEtag = raw.trim();
  } catch {
    // no cached etag
  }

  if (options.check) {
    const latestResult = await findLatestRelease(
      releasesUrl,
      options.version,
      request,
      options.channel ?? "stable",
      cachedEtag,
    );
    if ("notModified" in latestResult) {
      const rules = await ruleChanges(before, {});
      return upToDateResult(before.info, rules, cache, {
        createdAt: before.info.createdAt,
        contentDigest: before.info.contentDigest,
        signer: before.info.signer,
      });
    }
    const latest = latestResult.release;
    const rules = await ruleChanges(before, {});
    const isNewer = compareBundleVersions(latest.version, before.info.version) > 0;
    if (!isNewer || (before.info.source === "bundled" && latest.version <= before.info.reviewedThrough)) {
      return upToDateResult(before.info, rules, cache, {
        createdAt: before.info.createdAt,
        contentDigest: before.info.contentDigest,
        signer: before.info.signer,
      });
    }
    return {
      schemaVersion: DATA_UPDATE_SCHEMA_VERSION,
      status: "update-available",
      from: describeSource(before.info),
      to: { source: "remote", version: latest.version },
      createdAt: null,
      contentDigest: null,
      signer: null,
      rules,
      summary: computeRuleDeltaSummary(rules),
      cacheDirectory: cache,
    };
  }

  const latestResult = await findLatestRelease(
    releasesUrl,
    options.version,
    request,
    options.channel ?? "stable",
    cachedEtag,
  );

  if ("notModified" in latestResult) {
    const rules = await ruleChanges(before, {});
    return upToDateResult(before.info, rules, cache, {
      createdAt: before.info.createdAt,
      contentDigest: before.info.contentDigest,
      signer: before.info.signer,
    });
  }

  const latest = latestResult.release;
  const bundleDl = await download(latest.bundleUrl, MAXIMUM_BUNDLE_BYTES, `data bundle ${latest.version}`, request);
  const bytes = bundleDl.bytes;
  const sigDl = await download(
    latest.signatureUrl,
    MAXIMUM_SIGNATURE_BYTES,
    `the signature of ${latest.version}`,
    request,
  );
  const signature = Buffer.from(sigDl.bytes).toString("utf8");
  const verified = verifyRelease(latest, bytes, signature, options);

  let releaseLog: AuthenticatedReleaseLog | undefined;
  if (options.version === undefined && latest.releaseLogUrl && latest.releaseLogSignatureUrl) {
    const [log, logSignature] = await Promise.all([
      download(latest.releaseLogUrl, MAXIMUM_BUNDLE_BYTES, `the release log of ${latest.version}`, request),
      download(
        latest.releaseLogSignatureUrl,
        MAXIMUM_SIGNATURE_BYTES,
        `the release log signature of ${latest.version}`,
        request,
      ),
    ]);
    releaseLog = authenticateReleaseLog(log.bytes, Buffer.from(logSignature.bytes).toString("utf8"), options);
  }

  return applyUpdate(
    {
      before,
      bytes,
      signature,
      bundle: verified.bundle,
      signer: verified.signer,
      rules: await ruleChanges(before, verified.bundle.files),
      cache,
      releaseLog,
      releasesEtag: latestResult.etag,
    },
    options,
  );
}

/**
 * Backward compatibility alias for {@link update}.
 * @deprecated Import from `@velella/ebb` instead; subpath imports will be removed in 1.0.
 */
export const updateData = update;

export interface DataRollbackOptions extends DataSourceOptions {
  fetch?: typeof fetch;
}

/**
 * Rolls back the active data to the previous cached version or back to bundled data if no previous cache exists.
 */
export async function rollback(options: DataRollbackOptions = {}): Promise<DataUpdateResult> {
  const cache = options.cacheDirectory ?? defaultCacheDirectory();
  await assertCacheWritable(cache);

  try {
    return await withCacheLock(
      cache,
      async () => {
        const current = await resolveActiveData(options);

        if (current.info.source !== "cache") {
          throw new DataUpdateError(
            `Cannot roll back: active data is ${current.info.source} (${current.info.version}), not a downloaded update.`,
          );
        }

        let previousVersion: string | null = null;
        const previousFilePath = join(cache, "data", PREVIOUS_FILE);
        try {
          const raw = await readFile(previousFilePath, "utf8");
          const parsed = JSON.parse(raw) as { version?: string };
          if (typeof parsed.version === "string") {
            previousVersion = parsed.version;
          }
        } catch {
          // previous.json does not exist
        }

        if (!previousVersion) {
          try {
            const entries = (await readdir(join(cache, "data"), { withFileTypes: true }))
              .filter((entry) => entry.isDirectory() && /^\d{4}\.\d{2}\.\d{2}/.test(entry.name))
              .map((entry) => entry.name)
              .filter((name) => compareBundleVersions(name, current.info.version) < 0)
              .sort(compareBundleVersions);
            if (entries.length > 0) {
              previousVersion = entries[entries.length - 1]!;
            }
          } catch {
            // directory error
          }
        }

        const activeFilePath = join(cache, "data", ACTIVE_FILE);

        if (previousVersion) {
          await writeAtomically(activeFilePath, `${JSON.stringify({ version: previousVersion })}\n`);
          try {
            await rm(previousFilePath, { force: true });
          } catch {
            // ignore
          }
        } else {
          try {
            await rm(activeFilePath, { force: true });
            await rm(previousFilePath, { force: true });
          } catch {
            // ignore
          }
        }

        const after = await resolveActiveData(options);
        const rules = await ruleChanges(current, await extractRegistryFiles(after));
        const summary = computeRuleDeltaSummary(rules);

        return {
          schemaVersion: DATA_UPDATE_SCHEMA_VERSION,
          status: "rolled-back",
          from: describeSource(current.info),
          to: describeSource(after.info),
          createdAt: after.info.createdAt,
          contentDigest: after.info.contentDigest,
          signer: after.info.signer,
          rules,
          summary,
          cacheDirectory: cache,
        };
      },
      { timeoutMs: (options as DataUpdateOptions).lockTimeoutMs },
    );
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;
    if (error?.code === "EACCES" || error?.code === "EROFS" || error?.code === "EPERM") {
      throw new DataUpdateError(
        `Cache directory "${cache}" is read-only. Cannot write updates to this directory.`,
        "cache-read-only",
      );
    }
    throw err;
  }
}
