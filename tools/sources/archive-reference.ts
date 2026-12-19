import { isIsoDate } from "../../src/registry.js";

export function captureDay(timestamp: string): string {
  return `${timestamp.slice(0, 4)}-${timestamp.slice(4, 6)}-${timestamp.slice(6, 8)}`;
}

export function replayTimestamp(url: string | undefined): string | undefined {
  return /^https:\/\/web\.archive\.org\/web\/(\d{14})(?:[a-z]{2}_)?\/https?:\/\//.exec(url ?? "")?.[1];
}

export function validCaptureTimestamp(timestamp: string): boolean {
  return (
    /^\d{8}(?:[01]\d|2[0-3])[0-5]\d[0-5]\d$/.test(timestamp) &&
    !timestamp.endsWith("000000") &&
    isIsoDate(captureDay(timestamp))
  );
}

export function matchesCaptureSource(input: URL, original: URL): boolean {
  return (
    original.protocol === input.protocol &&
    !original.username &&
    !original.password &&
    original.hostname === input.hostname &&
    original.port === input.port &&
    original.pathname === input.pathname &&
    original.search === input.search
  );
}

/** Validate an immutable reference offline. The capture itself is verified by the archival tool. */
export function hasArchiveReference(archiveUrl: unknown, archivedAt: unknown): boolean {
  if (typeof archiveUrl !== "string" || !isIsoDate(archivedAt)) return false;
  const timestamp = replayTimestamp(archiveUrl);
  if (timestamp !== undefined) return validCaptureTimestamp(timestamp) && captureDay(timestamp) === archivedAt;
  return /^https:\/\/(?:archive\.(?:today|ph|is|li|md|vn)\/(?!(?:newest|submit|search)$)[a-z\d]{4,12}|raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[a-f0-9]{40}\/.+|gitlab\.com\/(?:[\w.-]+\/){2,}-\/raw\/[a-f0-9]{40}\/[^?#]+)$/i.test(
    archiveUrl,
  );
}
