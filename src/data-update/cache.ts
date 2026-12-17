import { access, constants, mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { BUNDLE_FILE, SIGNATURE_FILE } from "../data-source.js";
import { DataUpdateError } from "./types.js";
import { compareBundleVersions } from "./download.js";

export const PREVIOUS_FILE = "previous.json";
export const RELEASES_ETAG_FILE = "releases-etag.txt";

const KEEP_VERSIONS = 3;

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

export async function assertCacheWritable(cache: string): Promise<void> {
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

export async function prune(cache: string, keep: string): Promise<void> {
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

/** Replaces the bundle directory with the verified files, all at once: a half-written bundle is never left behind. */
export async function stageBundle(directory: string, bytes: Uint8Array, signature: string): Promise<void> {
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
