import { versionScheme } from "../../src/vers.js";
import { readCache, writeCache } from "./kit/cache.js";
import { conditionalHeaders, httpTransport, responseValidators, retryHttp } from "./kit/http.js";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { normalizeProject } from "./pypi.js";
import type { ImporterContext } from "./types.js";
import { ImporterError } from "./types.js";

interface CachedResponse {
  etag?: string;
  modified?: string;
  body: string;
}

export interface PypiSimpleFile {
  filename?: unknown;
  hashes?: { sha256?: unknown } | unknown;
  yanked?: unknown;
  "upload-time"?: unknown;
}

export interface PypiSimpleProject {
  name?: unknown;
  meta?: unknown;
  "project-status"?: { status?: unknown; reason?: unknown } | unknown;
  files?: unknown;
}

export type PypiYankMarker =
  | { readonly kind: "missing" }
  | { readonly kind: "false" }
  | { readonly kind: "true" }
  | { readonly kind: "empty"; readonly reason: "" }
  | { readonly kind: "reason"; readonly reason: string }
  | { readonly kind: "invalid" };

/** The Simple API file projection shared by status, audit and yank evidence. */
export function compactPypiSimpleProject(value: PypiSimpleProject): string {
  const out: Record<string, unknown> = {};
  if (value.name !== undefined) out.name = value.name;
  if (value.meta !== undefined) out.meta = value.meta;
  if (value["project-status"] !== undefined) out["project-status"] = value["project-status"];
  if (Array.isArray(value.files)) {
    out.files = value.files.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return {};
      const file = entry as Record<string, unknown>;
      const compact: Record<string, unknown> = {};
      if (typeof file.filename === "string") compact.filename = file.filename;
      const sha256 = (file.hashes as { sha256?: unknown } | undefined)?.sha256;
      if (typeof sha256 === "string") compact.hashes = { sha256 };
      if (Object.hasOwn(file, "yanked")) compact.yanked = file.yanked;
      if (typeof file["upload-time"] === "string") compact["upload-time"] = file["upload-time"];
      return compact;
    });
  } else if (value.files !== undefined) out.files = value.files;
  return JSON.stringify(out);
}

export function pypiYankMarker(file: unknown): PypiYankMarker {
  if (!file || typeof file !== "object" || Array.isArray(file) || !Object.hasOwn(file, "yanked")) {
    return { kind: "missing" };
  }
  const value = (file as { yanked?: unknown }).yanked;
  if (value === false) return { kind: "false" };
  if (value === true) return { kind: "true" };
  if (typeof value === "string") {
    return value === "" ? { kind: "empty", reason: "" } : { kind: "reason", reason: value };
  }
  return { kind: "invalid" };
}

export function isPypiYanked(marker: PypiYankMarker): boolean {
  return marker.kind === "true" || marker.kind === "empty" || marker.kind === "reason";
}

function decodeAttribute(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

/** PEP 503/691 JSON and the HTML Simple API differ only in how they carry the same file flags. */
function parseSimpleHtml(body: string): PypiSimpleProject {
  const files: PypiSimpleFile[] = [];
  for (const match of body.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/gi)) {
    const attributes = match[1]!;
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes);
    if (!hrefMatch) continue;
    const href = decodeAttribute(hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "");
    let filename = decodeAttribute(match[2]!.trim());
    if (!filename) {
      try {
        filename = decodeURIComponent(new URL(href).pathname.split("/").at(-1) ?? "");
      } catch {
        continue;
      }
    }
    if (!filename) continue;
    const file: PypiSimpleFile = { filename };
    const hash = /(?:^|#)sha256=([a-f0-9]{64})(?:&|$)/i.exec(href);
    if (hash) file.hashes = { sha256: hash[1]!.toLowerCase() };
    const yanked = /(?:^|\s)data-yanked(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?(?=\s|$)/i.exec(attributes);
    if (yanked) {
      const raw = yanked[1] ?? yanked[2] ?? yanked[3];
      file.yanked = raw === undefined ? "" : decodeAttribute(raw);
    }
    files.push(file);
  }
  if (files.length === 0) throw new Error("No Simple API file links.");
  const project: PypiSimpleProject = { files };
  const status = /<meta\b[^>]*\bname\s*=\s*["']pypi:project-status["'][^>]*\bcontent\s*=\s*["']([^"']+)["']/i.exec(
    body,
  );
  if (status) project["project-status"] = { status: status[1] };
  return project;
}

export function parsePypiSimpleDocument(body: string): PypiSimpleProject {
  if (body.trimStart().startsWith("<")) return parseSimpleHtml(body);
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw new SyntaxError("Response is not valid JSON.");
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Invalid PyPI Simple project response.");
  }
  return value as PypiSimpleProject;
}

function hasSimpleLifecycleClaim(project: PypiSimpleProject): boolean {
  const status = (project["project-status"] as { status?: unknown } | undefined)?.status;
  if (status === "archived" || status === "deprecated" || status === "quarantined") return true;
  if (!Array.isArray(project.files)) return false;
  return project.files.some((file) => {
    const marker = pypiYankMarker(file);
    return marker.kind === "invalid" || isPypiYanked(marker);
  });
}

function fileVersion(filename: string, project: string): string | undefined {
  const normalized = normalizeProject(project);
  if (!/^[a-z0-9-]+$/u.test(normalized)) return undefined;
  const prefix = new RegExp(`^${normalized.replaceAll("-", "[-_.]+")}[-_.]+(.+)$`, "iu");
  let candidate: string | undefined;
  if (/\.whl$/iu.test(filename)) {
    const parts = filename.slice(0, -4).split("-");
    if (parts.length >= 5) candidate = parts[1];
  } else {
    let stem = filename;
    let suffix = "";
    for (const ending of [
      ".tar.gz",
      ".tar.bz2",
      ".tar.xz",
      ".tar.zst",
      ".tgz",
      ".tbz2",
      ".tbz",
      ".zip",
      ".tar",
      ".egg",
      ".exe",
      ".msi",
    ]) {
      if (stem.toLowerCase().endsWith(ending)) {
        stem = stem.slice(0, -ending.length);
        suffix = ending;
        break;
      }
    }
    if (suffix === ".egg") stem = stem.replace(/-py\d+(?:\.\d+)?$/iu, "");
    if (suffix === ".exe" || suffix === ".msi") stem = stem.replace(/[-_.]win(?:32|64|amd64)?$/iu, "");
    const match = prefix.exec(stem);
    if (match) candidate = match[1];
  }
  if (!candidate) return undefined;
  candidate = candidate
    .trim()
    .replace(/^v(?=\d)/iu, "")
    .toLowerCase();
  try {
    versionScheme("pypi").compare(candidate, candidate);
  } catch {
    return undefined;
  }
  return candidate;
}

export const pypiArtifactVersion = fileVersion;

/** Unique PyPI artifact versions parsed from a Simple API response. */
export function pypiSimpleVersions(body: string, project: string): string[] {
  const files = parsePypiSimpleDocument(body).files;
  if (!Array.isArray(files)) return [];
  return [
    ...new Set(
      files.flatMap((file) => {
        if (!file || typeof file !== "object" || typeof (file as { filename?: unknown }).filename !== "string")
          return [];
        const version = pypiArtifactVersion((file as { filename: string }).filename, project);
        return version ? [version] : [];
      }),
    ),
  ];
}

/** Caches only the fields read by the PyPI importers, even on large projects. */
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
      let simple: PypiSimpleProject | undefined;
      if (endpoint === "simple") {
        try {
          simple = parsePypiSimpleDocument(raw);
        } catch (error) {
          if (error instanceof SyntaxError) throw new Error(`Response from ${url} is not valid JSON.`);
          throw error;
        }
        value = simple;
      } else {
        try {
          value = JSON.parse(raw);
        } catch {
          throw new Error(`Response from ${url} is not valid JSON.`);
        }
      }
      const compact = endpoint === "simple" ? compactPypiSimpleProject(simple!) : releaseBody(value);
      const fields = value as {
        "project-status"?: { status?: string };
        info?: { classifiers?: string[] };
      };
      const flagged =
        endpoint === "simple"
          ? hasSimpleLifecycleClaim(simple!)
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
