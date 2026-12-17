import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DataBundleError } from "../data-bundle.js";
import { extendsReleaseLog, ReleaseLogError, verifyReleaseLog } from "../data-release-log.js";
import { DataSignatureError } from "../data-signature.js";
import { verifyDataArtifact, verifyDataBundle } from "../data-source.js";
import type { DataSourceOptions, VerifiedDataBundle } from "../data-source.js";
import { DataUpdateError, type DataUpdateOptions } from "./types.js";
import { RELEASE_LOG_FILE, type LatestRelease } from "./download.js";
import { writeAtomically } from "./cache.js";

const VERIFIED_RELEASE_LOG_FILE = "release-log.verified.json";

/** Checks the signature and the signed version. Any failure refuses the whole download. */
export function verifyRelease(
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

export interface AuthenticatedReleaseLog {
  text: string;
  signature: string;
}

export function authenticateReleaseLog(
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

export async function readOptionalFile(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function assertHistoryContinues(
  cache: string,
  incoming: AuthenticatedReleaseLog,
  options: DataSourceOptions,
) {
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

export async function writeVerifiedHistory(cache: string, history: AuthenticatedReleaseLog): Promise<void> {
  const data = join(cache, "data");
  // Keep the readable log for existing CLI consumers. Only the atomic authenticated pair is a trust baseline.
  await writeAtomically(join(data, RELEASE_LOG_FILE), history.text);
  await writeAtomically(join(data, VERIFIED_RELEASE_LOG_FILE), JSON.stringify(history));
}
