import { responseHash } from "./cache.js";
import { setTimeout as delay } from "node:timers/promises";
import { ImporterError, type ImporterContext } from "../types.js";

export interface ResponseReceipt {
  url: string;
  status: number;
  sha256: string;
}

interface Validators {
  etag?: string;
  modified?: string;
}

export function conditionalHeaders(prior?: Validators) {
  return {
    ...(prior?.etag && { "if-none-match": prior.etag }),
    ...(prior?.modified && { "if-modified-since": prior.modified }),
  };
}

export function responseValidators(headers: Headers): Validators {
  const etag = headers.get("etag");
  const modified = headers.get("last-modified");
  return { ...(etag && { etag }), ...(modified && { modified }) };
}

export function retrySeconds(value: string | null, attempt: number): number {
  const seconds = value === null ? 0 : /^\d+$/u.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
  return Math.max(2 ** attempt, Number.isFinite(seconds) ? seconds : 0);
}

interface HttpRead {
  response: Response;
  body: string;
}

export class HttpBodyError extends Error {}

/** Retry transient failures without touching successful response bodies. */
export async function retryHttp(
  read: () => Promise<HttpRead>,
  {
    attempts,
    wait = delay,
    onResponse,
    retryBody = true,
    maxWaitSeconds = 120,
  }: {
    attempts: number;
    wait?: (ms: number) => Promise<unknown>;
    onResponse?: (response: Response, seconds: number, last: boolean) => void;
    retryBody?: boolean;
    maxWaitSeconds?: number;
  },
): Promise<HttpRead> {
  for (let attempt = 0; ; attempt++) {
    const last = attempt + 1 >= attempts;
    let result: HttpRead;
    try {
      result = await read();
    } catch (error) {
      if (last || error instanceof ImporterError || (!retryBody && error instanceof HttpBodyError)) throw error;
      await wait(1000 * 2 ** attempt);
      continue;
    }
    const { response } = result;
    const seconds = retrySeconds(response.headers.get("retry-after"), attempt);
    onResponse?.(response, seconds, last);
    if (last || seconds > maxWaitSeconds || (response.status !== 429 && response.status < 500)) return result;
    await wait(seconds * 1000);
  }
}

/** One policy and request budget per run, with independent host spacing and cooldowns. */
export function httpTransport({
  request,
  wait = delay,
  spacing = (_host: string) => 0,
  cap = Infinity,
  record,
  onRequest,
  maxWaitSeconds = 120,
}: {
  request?: typeof fetch | undefined;
  wait?: (ms: number) => Promise<unknown>;
  spacing?: (host: string) => number;
  cap?: number;
  record?: ((receipt: ResponseReceipt) => void) | undefined;
  onRequest?: (() => void) | undefined;
  /** A longer cooldown stops the run instead of being waited out. */
  maxWaitSeconds?: number;
} = {}) {
  const next = new Map<string, number>();
  const cooldown = new Map<string, number>();
  let requests = 0;
  return {
    wait,
    async read(url: string | URL, init: RequestInit, timeoutMs?: number, readMissing = false) {
      const host = new URL(url).host;
      const blockedUntil = cooldown.get(host) ?? 0;
      if (blockedUntil - Date.now() > maxWaitSeconds * 1000) {
        throw new ImporterError(`Registry scan paused: HTTP 429 cooldown for ${host}.`);
      }
      if (requests >= cap) throw new ImporterError(`Registry scan paused: request cap (${cap}) reached.`);
      requests++;
      const start = Math.max(Date.now(), next.get(host) ?? 0, blockedUntil);
      next.set(host, start + spacing(host));
      const remaining = start - Date.now();
      if (remaining > 0) await wait(remaining);
      onRequest?.();
      const response = await (request ?? globalThis.fetch)(url, {
        ...init,
        ...(timeoutMs !== undefined && { signal: AbortSignal.timeout(timeoutMs) }),
      });
      if (response.status === 429) {
        cooldown.set(host, Date.now() + 1000 * retrySeconds(response.headers.get("retry-after"), 0));
      }
      try {
        if (record) {
          const bytes = new Uint8Array(await response.arrayBuffer());
          record({ url: String(url), status: response.status, sha256: responseHash(bytes) });
          return { response, body: new TextDecoder().decode(bytes) };
        }
        if (response.ok || (readMissing && response.status === 404)) return { response, body: await response.text() };
        await response.body?.cancel();
        return { response, body: "" };
      } catch (error) {
        throw new HttpBodyError(`Could not read the response body from ${url}.`, { cause: error });
      }
    },
  };
}

/** A binary download for the few sources that `ImporterContext.fetchText` cannot carry. */
export async function liveBytes(url: string, timeoutMs: number, attempts = 3): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++)
    try {
      const response = await globalThis.fetch(url, {
        headers: { "user-agent": "ebb-importer (+https://github.com/velella-sh/ebb)" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new ImporterError(`GET ${url} failed: HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (attempt === attempts) throw new ImporterError(`GET ${url} failed: ${(error as Error).message}`);
    }
}

/** Where a request ends up after redirects, for services that answer with the address of what they made. */
export async function liveFinalUrl(url: string, timeoutMs: number): Promise<string> {
  const response = await globalThis.fetch(url, {
    headers: { "user-agent": "ebb-importer (+https://github.com/velella-sh/ebb)" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  await response.body?.cancel();
  if (!response.ok) throw new ImporterError(`GET ${url} failed: HTTP ${response.status}`);
  return response.url;
}

/** Save a page in the Wayback Machine and return the address of the raw capture. */
export async function archiveCapture(url: string): Promise<string> {
  const saved = await liveFinalUrl(`https://web.archive.org/save/${url}`, 120_000);
  const timestamp = /\/web\/(\d{14})\//u.exec(saved)?.[1];
  if (!timestamp) throw new ImporterError(`Could not archive ${url}.`);
  return `https://web.archive.org/web/${timestamp}id_/${url}`;
}

/** A context that reads from the network, for maintainer runs and scheduled CI. */
export function liveContext(
  now: Date = new Date(),
  timeoutMs = 30_000,
  githubToken?: string,
  transport = httpTransport(),
): ImporterContext {
  const cache = new Map<string, Validators & { body: string }>();
  return {
    now,
    async fetchText(url, options) {
      const method = options?.body === undefined ? "GET" : "POST";
      const key = JSON.stringify([url, options?.accept, options?.redirect]);
      const prior = method === "GET" && !options?.refresh ? cache.get(key) : undefined;
      let result: HttpRead;
      try {
        result = await retryHttp(
          async () => {
            const followPermanentRedirect = options?.redirect === "same-origin";
            const authenticateGitHub =
              followPermanentRedirect && githubToken && new URL(url).origin === "https://api.github.com";
            const request: RequestInit = {
              method,
              ...(options?.refresh && { cache: "reload" }),
              redirect: followPermanentRedirect ? "manual" : "follow",
              headers: {
                "user-agent": "ebb-importer (+https://github.com/velella-sh/ebb)",
                accept: options?.accept ?? "application/json,text/plain,text/html;q=0.8,*/*;q=0.5",
                // Node sends "*" by default, and Google then redirects some requests to a machine translation.
                "accept-language": "en",
                ...(authenticateGitHub ? { authorization: `Bearer ${githubToken}` } : {}),
                ...(options?.body === undefined ? {} : { "content-type": "application/json" }),
                ...conditionalHeaders(prior),
              },
              ...(options?.body === undefined ? {} : { body: options.body }),
            };
            if (options?.redirect === "error") request.redirect = "error";
            let { response, body } = await transport.read(url, request, timeoutMs);
            if (followPermanentRedirect && (response.status === 301 || response.status === 308)) {
              const location = response.headers.get("location");
              if (location) {
                const origin = new URL(url);
                const target = new URL(location, origin);
                if (
                  target.protocol === "https:" &&
                  target.origin === origin.origin &&
                  !target.username &&
                  !target.password
                ) {
                  ({ response, body } = await transport.read(
                    target.href,
                    { ...request, redirect: "error" },
                    timeoutMs,
                  ));
                }
              }
            }
            return { response, body };
          },
          { attempts: 2, wait: transport.wait },
        );
      } catch (error) {
        if (error instanceof ImporterError) throw error;
        throw new ImporterError(`${method} ${url} failed: ${(error as Error).message.slice(0, 120)}`);
      }
      const { response, body } = result;
      if (response.status === 304 && prior) return prior.body;
      if (!response.ok) throw new ImporterError(`${method} ${url} failed: HTTP ${response.status}`);
      if (method === "GET") {
        const validators = responseValidators(response.headers);
        if (validators.etag || validators.modified) {
          // Keep memory bounded for large scans; the persistent candidate cache is separate.
          if (cache.size >= 32) cache.delete(cache.keys().next().value!);
          cache.set(key, { ...validators, body });
        } else cache.delete(key);
      }
      return body;
    },
  };
}
