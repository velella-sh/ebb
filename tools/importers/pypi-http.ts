import { readCache, writeCache } from "./kit/cache.js";
import { conditionalHeaders, httpTransport, responseValidators, retryHttp } from "./kit/http.js";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { ImporterContext } from "./types.js";
import { ImporterError } from "./types.js";

interface CachedResponse {
  etag?: string;
  modified?: string;
  body: string;
}

/** Caches only the fields read by the two PyPI importers, even on large projects. */
function projectStatusBody(value: unknown): string {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid PyPI Simple project response.");
  }
  const { name, meta, "project-status": status } = value as Record<string, unknown>;
  return JSON.stringify({ name, meta, "project-status": status });
}

function releaseBody(value: unknown): string {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid PyPI JSON project response.");
  }
  const { info, urls } = value as { info?: Record<string, unknown>; urls?: Record<string, unknown>[] };
  return JSON.stringify({
    info: {
      name: info?.name,
      classifiers: info?.classifiers,
      summary: info?.summary,
      version: info?.version,
      requires_dist: info?.requires_dist,
    },
    urls: Array.isArray(urls) ? urls.map((file) => ({ upload_time_iso_8601: file?.upload_time_iso_8601 })) : [],
  });
}

async function cacheEntry(directory: string, key: string): Promise<CachedResponse | undefined> {
  const path = join(directory, key);
  try {
    const data = await readCache<CachedResponse>(path);
    return (typeof data?.etag === "string" || typeof data?.modified === "string") && typeof data.body === "string"
      ? data
      : undefined;
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** Serial PyPI reads with backoff and optional cross-run ETag revalidation. */
export function pypiHttpContext(
  inner: ImporterContext,
  directory?: string,
  request?: typeof fetch,
  wait: (milliseconds: number) => Promise<unknown> = delay,
  preserveClaims = false,
  transport = httpTransport({ request, wait, spacing: () => 250 }),
): ImporterContext {
  return {
    now: inner.now,
    async fetchText(url, options) {
      const match = /^https:\/\/pypi\.org\/(simple|pypi)\/([a-z0-9][a-z0-9-]*)(?:\/json|\/)$/u.exec(url);
      if (!match || options?.body !== undefined) return inner.fetchText(url, options);
      const [, endpoint, name] = match;
      const key = `${preserveClaims ? "claims-" : ""}${endpoint}-${name}.json`;
      const cached =
        directory && endpoint === "simple" && !options?.refresh ? await cacheEntry(directory, key) : undefined;
      let result: Awaited<ReturnType<typeof transport.read>>;
      try {
        result = await retryHttp(
          () =>
            transport.read(
              url,
              {
                redirect: "error",
                headers: {
                  accept: options?.accept ?? "application/json",
                  "user-agent": "ebb-importer (+https://github.com/velella-sh/ebb)",
                  ...conditionalHeaders(cached),
                },
              },
              15_000,
            ),
          {
            attempts: 3,
            wait,
            onResponse(response, seconds, last) {
              const failure = `GET ${url} failed: HTTP ${response.status}`;
              if (response.status === 403) throw new ImporterError(`PyPI scan paused: ${failure}.`);
              if (
                (response.status === 429 || response.status >= 500) &&
                (seconds > 120 || (last && response.status === 429))
              ) {
                throw new ImporterError(`PyPI scan paused: ${failure}; retry after ${seconds}s.`);
              }
            },
          },
        );
      } catch (error) {
        if (error instanceof ImporterError) throw error;
        throw new ImporterError(`GET ${url} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      const { response, body: raw } = result;
      if (response.status === 304 && cached) return cached.body;
      if (!response.ok) throw new ImporterError(`GET ${url} failed: HTTP ${response.status}`);
      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        throw new Error(`Response from ${url} is not valid JSON.`);
      }
      const compact = endpoint === "simple" ? projectStatusBody(value) : releaseBody(value);
      const fields = value as {
        "project-status"?: { status?: string };
        info?: { classifiers?: string[] };
      };
      const status = fields["project-status"]?.status;
      const flagged =
        endpoint === "simple"
          ? status === "archived" || status === "deprecated" || status === "quarantined"
          : Array.isArray(fields.info?.classifiers) &&
            fields.info.classifiers.includes("Development Status :: 7 - Inactive");
      const body = preserveClaims && flagged ? raw : compact;
      const validators = responseValidators(response.headers);
      if (directory && endpoint === "simple" && (validators.etag || validators.modified)) {
        await mkdir(directory, { recursive: true });
        await writeCache(join(directory, key), { ...validators, body });
      }
      return body;
    },
  };
}
