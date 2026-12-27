import { DataUpdateError } from "./types.js";

/** Where releases are listed. `EBB_DATA_URL` points this at a mirror or, in tests, a local server. */
export const DEFAULT_RELEASES_URL = "https://api.github.com/repos/velella-sh/ebb/releases?per_page=30";
export const RELEASE_LOG_FILE = "release-log.jsonl";
export const RELEASE_LOG_SIGNATURE_FILE = `${RELEASE_LOG_FILE}.sigstore.json`;

export const MAXIMUM_BUNDLE_BYTES = 20 * 1024 * 1024;
export const MAXIMUM_SIGNATURE_BYTES = 1024 * 1024;
export const MAXIMUM_DELTA_BYTES = 8 * 1024 * 1024;
const MAXIMUM_LISTING_BYTES = 4 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

const TAG_PATTERN = /^data-v(\d{4}\.\d{2}\.\d{2}(?:\.\d+)?(?:-[a-zA-Z0-9.]+)?)$/;

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
}
/** The newest release the listing offers that carries a bundle and its signature. */
export type LatestRelease = {
  version: string;
  bundleUrl: string;
  signatureUrl: string;
  deltaUrl?: string | undefined;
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

export async function download(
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
    // `.delta-large.json` is over the 0.3.x memory budget; the name hides it from those readers.
    const delta = ["delta", "delta-large"]
      .map((kind) => release.assets?.find((asset) => asset.name === `ebb-data-${version}.${kind}.json`))
      .find(Boolean);
    const releaseLog = release.assets?.find((asset) => asset.name === RELEASE_LOG_FILE);
    const releaseLogSignature = release.assets?.find((asset) => asset.name === RELEASE_LOG_SIGNATURE_FILE);
    if (!best || compareBundleVersions(version, best.version) > 0) {
      best = {
        version,
        bundleUrl: bundle.browser_download_url,
        signatureUrl: signature.browser_download_url,
        ...(delta ? { deltaUrl: delta.browser_download_url } : {}),
        releaseLogUrl: releaseLog?.browser_download_url,
        ...(releaseLogSignature ? { releaseLogSignatureUrl: releaseLogSignature.browser_download_url } : {}),
      };
    }
  }
  return best;
}

type FindReleaseResult = { release: LatestRelease; etag?: string | undefined } | { notModified: true };

/** The newest release the listing offers (or the exact one asked for); its absence is an error. */
export async function findLatestRelease(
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
