import { readFile } from "node:fs/promises";
import http from "node:http";
import { dirname, basename, join } from "node:path";
import { BUNDLE_FILE, cachedBundleDirectory, defaultCacheDirectory, resolveActiveData } from "./data-source.js";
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
  MAXIMUM_DELTA_BYTES,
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
import {
  checkDeltaTargetSignature,
  deltaBaseMatches,
  LARGE_DELTA_MEMORY_BYTES,
  parseDataDelta,
  reconstructDataDelta,
} from "./data-update/delta.js";

export {
  DATA_UPDATE_SCHEMA_VERSION,
  DataUpdateError,
  type DataUpdateResult,
  type DataUpdateOptions,
  type DataRollbackOptions,
} from "./data-update/types.js";

export {
  DEFAULT_RELEASES_URL,
  MAXIMUM_DELTA_BYTES,
  compareBundleVersions,
  latestDataRelease,
} from "./data-update/download.js";

export { PREVIOUS_FILE, RELEASES_ETAG_FILE, writeAtomically } from "./data-update/cache.js";

export { rollback } from "./data-update/apply.js";

export { ReleaseLogError } from "./data-release-log.js";
export { CacheLockError, cacheLockPath } from "./cache-lock.js";

export {
  DATA_DELTA_SCHEMA_VERSION,
  DataDeltaError,
  MAX_DELTA_MEMORY_BYTES,
  MAX_DELTA_OPERATIONS,
  MAX_DELTA_OUTPUT_BYTES,
  checkDeltaTargetSignature,
  createDataDelta,
  deltaBaseMatches,
  parseDataDelta,
  reconstructDataDelta,
  serializeDataDelta,
  validateDataDeltaManifest,
  type CreateDataDeltaOptions,
  type DataDelta,
  type DataDeltaBase,
  type DataDeltaManifest,
  type DataDeltaOperation,
  type DataDeltaTarget,
} from "./data-update/delta.js";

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

  if (options.from && options.delta) {
    throw new DataUpdateError("Use either --from for a full bundle or --delta for a delta manifest, not both.");
  }
  const isOffline = process.env.EBB_OFFLINE === "1" || options.offline === true;
  if (isOffline && !options.from && !options.delta) {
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

  if (options.delta) {
    const deltaPath = options.delta;
    let deltaBytes: Uint8Array;
    try {
      deltaBytes = await readFile(deltaPath);
    } catch (err) {
      throw new DataUpdateError(`Could not read delta file at "${deltaPath}": ${(err as Error).message}`);
    }
    const delta = parseDataDelta(deltaBytes, LARGE_DELTA_MEMORY_BYTES);
    let baseBytes: Uint8Array;
    if (options.base) {
      try {
        baseBytes = await readFile(options.base);
      } catch (err) {
        throw new DataUpdateError(`Could not read base bundle at "${options.base}": ${(err as Error).message}`);
      }
    } else {
      if (before.info.source !== "cache") {
        throw new DataUpdateError(
          "A local delta needs the base bundle. Pass --base <bundle> or activate the matching cached data first.",
        );
      }
      const cachedBase = join(cachedBundleDirectory(cache, before.info.version), BUNDLE_FILE);
      try {
        baseBytes = await readFile(cachedBase);
      } catch {
        throw new DataUpdateError(`The active cached base bundle is missing at "${cachedBase}". Pass --base <bundle>.`);
      }
    }
    if (!deltaBaseMatches(delta, baseBytes)) {
      throw new DataUpdateError("Refusing delta: the supplied base bundle does not match the delta base identity.");
    }
    const targetBytes = reconstructDataDelta(delta, baseBytes, LARGE_DELTA_MEMORY_BYTES);
    const signaturePath = options.signature ?? join(dirname(deltaPath), delta.manifest.target.signature.name);
    let signature: string;
    try {
      signature = await readFile(signaturePath, "utf8");
    } catch (err) {
      throw new DataUpdateError(
        `Could not read target signature file at "${signaturePath}": ${(err as Error).message}`,
      );
    }
    checkDeltaTargetSignature(delta, Buffer.from(signature));
    const version = delta.manifest.target.version;
    const verified = verifyRelease(
      { version, bundleUrl: deltaPath, signatureUrl: signaturePath, deltaUrl: deltaPath },
      targetBytes,
      signature,
      options,
    );
    let releaseLog: AuthenticatedReleaseLog | undefined;
    if (options.version === undefined) {
      const [log, logSignature] = await Promise.all([
        readOptionalFile(join(dirname(deltaPath), RELEASE_LOG_FILE)),
        readOptionalFile(join(dirname(deltaPath), RELEASE_LOG_SIGNATURE_FILE)),
      ]);
      if (log && logSignature) releaseLog = authenticateReleaseLog(log, logSignature.toString("utf8"), options);
    }
    return applyUpdate(
      {
        before,
        bytes: targetBytes,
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
  const releaseDl = async (): Promise<{ bytes: Uint8Array; signature: string }> => {
    const bundleDl = await download(latest.bundleUrl, MAXIMUM_BUNDLE_BYTES, `data bundle ${latest.version}`, request);
    const sigDl = await download(
      latest.signatureUrl,
      MAXIMUM_SIGNATURE_BYTES,
      `the signature of ${latest.version}`,
      request,
    );
    return { bytes: bundleDl.bytes, signature: Buffer.from(sigDl.bytes).toString("utf8") };
  };
  let bytes: Uint8Array;
  let signature: string;
  let verified: ReturnType<typeof verifyRelease> | undefined;
  if (latest.deltaUrl && before.info.source === "cache") {
    const cachedBase = join(cachedBundleDirectory(cache, before.info.version), BUNDLE_FILE);
    let baseBytes: Uint8Array | undefined;
    try {
      baseBytes = await readFile(cachedBase);
    } catch {
      baseBytes = undefined;
    }
    if (baseBytes) {
      const deltaDl = await download(latest.deltaUrl, MAXIMUM_DELTA_BYTES, `the delta for ${latest.version}`, request);
      const delta = parseDataDelta(deltaDl.bytes, LARGE_DELTA_MEMORY_BYTES);
      if (delta.manifest.target.version !== latest.version) {
        throw new DataUpdateError(
          `Refusing delta: it targets ${delta.manifest.target.version}, not ${latest.version}.`,
        );
      }
      if (deltaBaseMatches(delta, baseBytes)) {
        const sigDl = await download(
          latest.signatureUrl,
          MAXIMUM_SIGNATURE_BYTES,
          `the signature of ${latest.version}`,
          request,
        );
        const sigBytes = Buffer.from(sigDl.bytes);
        const sigName = basename(new URL(latest.signatureUrl).pathname);
        checkDeltaTargetSignature(delta, sigBytes, sigName);
        const targetBytes = reconstructDataDelta(delta, baseBytes, LARGE_DELTA_MEMORY_BYTES);
        signature = sigBytes.toString("utf8");
        verified = verifyRelease(latest, targetBytes, signature, options);
        bytes = targetBytes;
      } else {
        ({ bytes, signature } = await releaseDl());
      }
    } else {
      ({ bytes, signature } = await releaseDl());
    }
  } else {
    ({ bytes, signature } = await releaseDl());
  }
  if (!verified) verified = verifyRelease(latest, bytes, signature, options);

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
 */
export const updateData = update;
