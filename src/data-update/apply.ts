import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { withCacheLock } from "../cache-lock.js";
import {
  BUNDLED_ECOSYSTEMS,
  checkRollbackGuard,
  DATA_BUNDLE_V2_SCHEMA_VERSION,
  type RollbackCheckTarget,
} from "../data-bundle.js";
import { ACTIVE_FILE, cachedBundleDirectory, defaultCacheDirectory, resolveActiveData } from "../data-source.js";
import type { VerifiedDataBundle } from "../data-source.js";
import {
  DATA_UPDATE_SCHEMA_VERSION,
  DataUpdateError,
  type DataUpdateResult,
  type DataUpdateOptions,
  type DataRollbackOptions,
} from "./types.js";
import { compareBundleVersions } from "./download.js";
import {
  PREVIOUS_FILE,
  RELEASES_ETAG_FILE,
  writeAtomically,
  assertCacheWritable,
  prune,
  stageBundle,
} from "./cache.js";
import { type AuthenticatedReleaseLog, assertHistoryContinues, writeVerifiedHistory } from "./verify.js";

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

export function computeRuleDeltaSummary(rules: DataUpdateResult["rules"]): {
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

export function describeSource(info: { source: string; version: string }): { source: string; version: string } {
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

/** Rules per registry before and after the update, for what changed. */
export async function ruleChanges(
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

export function upToDateResult(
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

/** Decides what the verified bundle changes on disk, and reports it. An unchanged bundle can still refresh its verified history. */
export async function applyUpdate(pending: PendingUpdate, options: DataUpdateOptions): Promise<DataUpdateResult> {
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
