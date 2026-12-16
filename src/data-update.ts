import { readFile } from "node:fs/promises";
import http from "node:http";
import { dirname, join } from "node:path";
import { defaultCacheDirectory, resolveActiveData } from "./data-source.js";
import { parseWithinWindow } from "./upcoming.js";
import {
  DATA_UPDATE_SCHEMA_VERSION,
  DataUpdateError,
  type DataUpdateResult,
  type DataUpdateOptions,
} from "./data-update/types.js";
import {
  DEFAULT_RELEASES_URL,
  MAXIMUM_BUNDLE_BYTES,
  MAXIMUM_SIGNATURE_BYTES,
  RELEASE_LOG_FILE,
  RELEASE_LOG_SIGNATURE_FILE,
  compareBundleVersions,
  download,
  findLatestRelease,
} from "./data-update/download.js";
import { RELEASES_ETAG_FILE } from "./data-update/cache.js";
import {
  verifyRelease,
  type AuthenticatedReleaseLog,
  authenticateReleaseLog,
  readOptionalFile,
} from "./data-update/verify.js";
import {
  computeRuleDeltaSummary,
  describeSource,
  ruleChanges,
  upToDateResult,
  applyUpdate,
} from "./data-update/apply.js";

export {
  DATA_UPDATE_SCHEMA_VERSION,
  DataUpdateError,
  type DataUpdateResult,
  type DataUpdateOptions,
  type DataRollbackOptions,
} from "./data-update/types.js";

export { DEFAULT_RELEASES_URL, compareBundleVersions, latestDataRelease } from "./data-update/download.js";

export { PREVIOUS_FILE, RELEASES_ETAG_FILE, writeAtomically } from "./data-update/cache.js";

export { rollback } from "./data-update/apply.js";

export { ReleaseLogError } from "./data-release-log.js";
export { CacheLockError, cacheLockPath } from "./cache-lock.js";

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
