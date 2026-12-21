import type { DataSourceOptions } from "../data-source.js";
import { type EbbErrorCode, EbbError } from "../errors.js";

export const DATA_UPDATE_SCHEMA_VERSION = "ebb.data-update.v1" as const;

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
  /** Explicit path to the bundle signature file (used with `from`, `delta` or `verify`). */
  signature?: string | undefined;
  /** Update from a local delta manifest file (all files supplied offline). */
  delta?: string | undefined;
  /** Base bundle for local delta reconstruction. Defaults to the active cached bundle. */
  base?: string | undefined;
  /** Run in offline mode; blocks network requests. */
  offline?: boolean | undefined;
  /** Skip checking network when cached data is newer than this window (e.g. "30d", "1w"). */
  ifOlderThan?: string | number | undefined;
  /** Maximum wait time in milliseconds to acquire the cache lock. */
  lockTimeoutMs?: number | undefined;
}

export interface DataRollbackOptions extends DataSourceOptions {
  fetch?: typeof fetch;
}
