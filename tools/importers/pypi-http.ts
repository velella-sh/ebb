import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { ImporterContext } from "./types.js";
import { ImporterError } from "./types.js";

interface CachedResponse {
  etag: string;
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
    const data = JSON.parse(await readFile(path, "utf8")) as CachedResponse;
    return typeof data?.etag === "string" && typeof data.body === "string" ? data : undefined;
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function retrySeconds(retryAfter: string | null, attempt: number): number {
  const seconds =
    retryAfter === null
      ? 0
      : /^\d+$/u.test(retryAfter)
        ? Number(retryAfter)
        : (Date.parse(retryAfter) - Date.now()) / 1000;
  return Math.max(2 ** attempt, Number.isNaN(seconds) ? 0 : seconds);
}

/** Serial PyPI reads with backoff and optional cross-run ETag revalidation. */
export function pypiHttpContext(
  inner: ImporterContext,
  directory?: string,
  request: typeof fetch = fetch,
  wait: (milliseconds: number) => Promise<unknown> = delay,
  preserveClaims = false,
): ImporterContext {
  let lastStart = 0;
  return {
    now: inner.now,
    async fetchText(url, options) {
      const match = /^https:\/\/pypi\.org\/(simple|pypi)\/([a-z0-9][a-z0-9-]*)(?:\/json|\/)$/u.exec(url);
      if (!match || options?.body !== undefined) return inner.fetchText(url, options);
      const [, endpoint, name] = match;
      const key = `${preserveClaims ? "claims-" : ""}${endpoint}-${name}.json`;
      const cached = directory && endpoint === "simple" ? await cacheEntry(directory, key) : undefined;
      let error = "unable to load response";
      for (let attempt = 0; attempt < 3; attempt++) {
        const spacing = 250 - (Date.now() - lastStart);
        if (spacing > 0) await wait(spacing);
        lastStart = Date.now();
        let response: Response;
        try {
          response = await request(url, {
            redirect: "error",
            signal: AbortSignal.timeout(15_000),
            headers: {
              accept: options?.accept ?? "application/json",
              "user-agent": "ebb-importer (+https://github.com/velella-sh/ebb)",
              ...(cached && { "if-none-match": cached.etag }),
            },
          });
        } catch (failure) {
          error = failure instanceof Error ? failure.message : String(failure);
          if (attempt < 2) await wait(1000 * 2 ** attempt);
          continue;
        }
        if (response.status === 304 && cached) return cached.body;
        if (response.ok) {
          let raw: string;
          let value: unknown;
          try {
            raw = await response.text();
            value = JSON.parse(raw);
          } catch (failure) {
            if (failure instanceof SyntaxError) throw new Error(`Response from ${url} is not valid JSON.`);
            error = failure instanceof Error ? failure.message : String(failure);
            if (attempt < 2) await wait(1000 * 2 ** attempt);
            continue;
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
          const etag = response.headers.get("etag");
          if (directory && endpoint === "simple" && etag) {
            await mkdir(directory, { recursive: true });
            const path = join(directory, key);
            const temporary = `${path}.${process.pid}.tmp`;
            await writeFile(temporary, JSON.stringify({ etag, body }));
            await rename(temporary, path);
          }
          return body;
        }
        error = `HTTP ${response.status}`;
        await response.body?.cancel();
        if (response.status === 403) throw new ImporterError(`PyPI scan paused: GET ${url} failed: ${error}.`);
        if (response.status !== 429 && response.status < 500) break;
        const seconds = retrySeconds(response.headers.get("retry-after"), attempt);
        // A server-directed cooldown must not turn into requests for the next project.
        if (seconds > 120 || (response.status === 429 && attempt === 2)) {
          throw new ImporterError(`PyPI scan paused: GET ${url} failed: ${error}; retry after ${seconds}s.`);
        }
        if (attempt < 2) await wait(seconds * 1000);
      }
      throw new ImporterError(`GET ${url} failed: ${error}`);
    },
  };
}
