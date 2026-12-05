import { readFile, rename, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { isIsoDate } from "../src/registry.js";
import { captureDay, matchesCaptureSource, replayTimestamp, validCaptureTimestamp } from "./archive-reference.js";

export const CDX_URL = "https://web.archive.org/cdx/search/cdx";
const DAY_MS = 86_400_000;

export interface Capture {
  timestamp: string;
  archiveUrl: string;
  archivedAt: string;
}

export type Verification =
  | ({ kind: "exact" } & Capture)
  | ({ kind: "nearest"; daysAway: number } & Capture)
  | { kind: "none" };

function dayMillis(day: string): number {
  if (!isIsoDate(day)) throw new Error(`Invalid archive date ${day}.`);
  return Date.parse(`${day}T00:00:00Z`);
}

interface ArchiveVerifierOptions {
  requestsPerMinute?: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  progressPath?: string;
  requestCapture?: (url: string, fetchFn: typeof fetch) => Promise<void>;
  requestLimit?: number;
}

/** A serial client shares a single request budget across capture lookups, retries, and submissions. */
export async function createArchiveVerifier(options: ArchiveVerifierOptions = {}) {
  const rate = options.requestsPerMinute ?? 12;
  if (!Number.isSafeInteger(rate) || rate < 1 || rate > 60)
    throw new Error("Archive rate must be 1–60 requests per minute.");
  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? sleep;
  const interval = Math.ceil(60_000 / rate);
  let requested = 0;
  let progress: Record<string, Capture | null> = {};
  if (options.progressPath) {
    try {
      progress = JSON.parse(await readFile(options.progressPath, "utf8")) as typeof progress;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  const request: typeof fetch = async (input, init) => {
    for (let attempt = 0; ; attempt++) {
      if (requested === options.requestLimit) throw new Error("Archive request budget exhausted.");
      if (requested > 0) await sleepFn(interval);
      requested += 1;
      const response = await fetchFn(input, {
        ...init,
        signal: init?.signal ?? AbortSignal.timeout(25_000),
      });
      if (response.status !== 429 || attempt >= 2) return response;
      const retryAfter = response.headers.get("Retry-After") ?? "";
      const delay = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1_000 : Date.parse(retryAfter) - Date.now();
      // Stop after a long deferral and let the next run resume from the checkpoint.
      if (delay > 60_000) return response;
      await response.body?.cancel();
      await sleepFn(Number.isFinite(delay) ? Math.max(0, delay) : 1_000);
    }
  };

  async function lookup(source: string, closest: string): Promise<Capture | null> {
    const input = new URL(source);
    input.hash = "";
    if (input.protocol !== "https:" || input.username || input.password)
      throw new Error(`Not an HTTPS source: ${source}`);
    const query = new URL(CDX_URL);
    query.search = new URLSearchParams({
      url: input.href,
      output: "json",
      fl: "timestamp,original,statuscode",
      filter: "statuscode:200",
      closest,
      sort: "closest",
      limit: "8",
    }).toString();
    const response = await request(query, { redirect: "error" });
    if (!response.ok) throw new Error(`Wayback CDX HTTP ${response.status} for ${source}.`);
    const body = await response.text();
    if (!body.trim()) return null;
    const rows: unknown = JSON.parse(body);
    if (
      !Array.isArray(rows) ||
      (rows.length > 0 && JSON.stringify(rows[0]) !== '["timestamp","original","statuscode"]')
    ) {
      throw new Error(`Unexpected Wayback CDX response for ${source}.`);
    }
    if (rows.length <= 1) return null;
    for (const row of rows.slice(1)) {
      if (!Array.isArray(row)) throw new Error(`Unexpected capture row for ${source}.`);
      const [timestamp, original, status] = row as unknown[];
      if (
        typeof timestamp !== "string" ||
        !validCaptureTimestamp(timestamp) ||
        typeof original !== "string" ||
        status !== "200"
      )
        continue;
      const captured = URL.parse(original);
      if (!captured || !matchesCaptureSource(input, captured)) continue;
      const archiveUrl = `https://web.archive.org/web/${timestamp}/${original}`;
      const replay = await request(archiveUrl, { redirect: "manual" });
      const memento = Date.parse(replay.headers.get("Memento-Datetime") ?? "");
      const capturedAt = Date.parse(
        `${captureDay(timestamp)}T${timestamp.slice(8, 10)}:${timestamp.slice(10, 12)}:${timestamp.slice(12, 14)}Z`,
      );
      await replay.body?.cancel();
      if (replay.status === 429) throw new Error(`Wayback replay HTTP 429 for ${source}.`);
      if (replay.status !== 200 || replay.url !== new URL(archiveUrl).href || memento !== capturedAt) continue;
      return { timestamp, archiveUrl, archivedAt: captureDay(timestamp) };
    }
    throw new Error(`Wayback CDX returned rows without a verified capture for ${source}.`);
  }

  return async (source: string, day: string, previousArchive?: string, submit = false): Promise<Verification> => {
    const accessed = dayMillis(day);
    const previous = replayTimestamp(previousArchive);
    const closest =
      previous !== undefined && validCaptureTimestamp(previous) ? previous : `${day.replaceAll("-", "")}120000`;
    // Checkpoints written before replay validation hold index candidates only.
    const key = JSON.stringify(["replay-v1", source, closest]);
    let cached = progress[key];
    if (cached !== undefined && cached !== null) {
      const prefix = `https://web.archive.org/web/${cached.timestamp}/`;
      const original = cached.archiveUrl.startsWith(prefix) ? URL.parse(cached.archiveUrl.slice(prefix.length)) : null;
      if (
        !original ||
        !matchesCaptureSource(new URL(source), original) ||
        !validCaptureTimestamp(cached.timestamp) ||
        cached.archivedAt !== captureDay(cached.timestamp)
      ) {
        cached = undefined;
      }
    }
    if (cached === undefined || (cached === null && submit)) {
      cached = await lookup(source, closest);
      if (cached === null && submit && options.requestCapture) {
        await options.requestCapture(source, request);
        const recent = new Date().toISOString().slice(0, 19).replace(/\D/g, "");
        for (let attempt = 0; attempt < 3 && cached === null; attempt++) {
          await sleepFn(10_000 * (attempt + 1));
          cached = await lookup(source, recent);
        }
      }
      progress[key] = cached;
      if (options.progressPath) {
        const temporaryPath = `${options.progressPath}.tmp`;
        await writeFile(temporaryPath, `${JSON.stringify(progress, null, 2)}\n`);
        await rename(temporaryPath, options.progressPath);
      }
    }
    if (cached === null) return { kind: "none" };
    if (previous === cached.timestamp) return { kind: "exact", ...cached };
    return {
      kind: "nearest",
      daysAway: Math.abs(dayMillis(cached.archivedAt) - accessed) / DAY_MS,
      ...cached,
    };
  };
}
