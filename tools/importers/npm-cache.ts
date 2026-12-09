import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { readPublic } from "../coverage/top-flags.js";
import type { NpmPackument } from "./npm-versions.js";
import { ImporterError, type ImporterContext } from "./types.js";

const replica = "https://replicate.npmjs.com";
const registry = "https://registry.npmjs.org";
const downloads = "https://api.npmjs.org";
export const NPM_WEEKLY_CAP = 15_000;
const rotationWeeks = 12;
const digest = (body: string) => createHash("sha256").update(body).digest("hex");

interface Progress {
  cursor: number;
  target: number;
  week: number;
  changed: Record<string, number>;
}

interface Entry {
  url: string;
  sha256: string;
  modified?: string;
  cursor: number;
  week: number;
  status: number;
  fields?: unknown;
}

async function readJson<T>(file: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

async function save(file: string, value: unknown) {
  const temp = `${file}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(value));
  await rename(temp, file);
}

export function lifecycleFields(body: string, latest: boolean) {
  const doc = JSON.parse(body) as NpmPackument & { version?: string; deprecated?: unknown };
  if (latest) return { name: doc.name, version: doc.version, deprecated: doc.deprecated };
  const tag = doc["dist-tags"]?.latest;
  return {
    name: doc.name,
    modified: doc.time?.modified ?? doc.modified,
    "dist-tags": doc["dist-tags"],
    versions:
      doc.versions &&
      Object.fromEntries(
        Object.entries(doc.versions).map(([version, row]) => [
          version,
          {
            deprecated: row.deprecated,
            ...(version === tag && { dependencies: row.dependencies, optionalDependencies: row.optionalDependencies }),
          },
        ]),
      ),
  };
}

/** Use the official registry change feed to avoid polling unchanged packuments. */
export async function npmCache(
  directory: string,
  now = new Date(),
  cap = NPM_WEEKLY_CAP,
  read: typeof readPublic = readPublic,
  wait: (milliseconds: number) => Promise<void> = delay,
) {
  await mkdir(directory, { recursive: true });
  const stateFile = join(directory, "changes.json");
  const week = Math.floor(now.getTime() / (7 * 86_400_000));
  let requests = 0;
  let next = 0;
  async function claimRequest(downloadLookup: boolean) {
    if (requests >= cap)
      throw new ImporterError(`npm scan paused at the request cap (${cap}); resume with the same cache.`);
    requests++;
    if (read === readPublic) {
      const start = Math.max(Date.now(), next);
      next = start + (downloadLookup ? 1000 : 125);
      await wait(Math.max(0, start - Date.now()));
    }
  }
  async function request(url: string, accept?: string, allowMissing = false) {
    const downloadLookup = url.startsWith(`${downloads}/`);
    for (let attempt = 0; ; attempt++) {
      try {
        if (read === readPublic) return await read(url, accept, allowMissing, () => claimRequest(downloadLookup));
        await claimRequest(downloadLookup);
        return await read(url, accept, allowMissing);
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        // Scoped download lookups cannot be batched. Let a shared runner's rate window cool down.
        if (!downloadLookup || attempt >= 2 || !/^HTTP 429\b/u.test(message) || /Retry-After exceeds/u.test(message))
          throw error;
        await wait(30_000 * (attempt + 1));
      }
    }
  }
  const trackedFile = join(directory, "tracked");
  const tracked = new Set(
    (
      await readFile(trackedFile, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return "";
      })
    )
      .split("\n")
      .filter(Boolean),
  );
  let state = await readJson<Progress>(stateFile);
  if (!state || (state.week < week && state.cursor === state.target)) {
    const { update_seq } = JSON.parse((await request(replica)).body) as { update_seq: number };
    if (!Number.isSafeInteger(update_seq) || update_seq < (state?.cursor ?? 0))
      throw new Error("Invalid npm replication watermark.");
    state = { cursor: state?.cursor ?? update_seq, target: update_seq, week, changed: state?.changed ?? {} };
    await save(stateFile, state);
  }
  const progress = state;
  while (progress.cursor < progress.target) {
    const url = `${replica}/_changes?since=${progress.cursor}&limit=10000`;
    const { results, last_seq } = JSON.parse((await request(url)).body) as {
      results: { id: string; seq: number }[];
      last_seq: number;
    };
    if (!Array.isArray(results) || !Number.isSafeInteger(last_seq) || last_seq < progress.cursor)
      throw new Error("Invalid npm change-feed page.");
    if (results.length === 10_000 && last_seq === progress.cursor)
      throw new Error("The npm change feed did not advance.");
    for (const { id, seq } of results) {
      if (typeof id !== "string" || !Number.isSafeInteger(seq) || seq <= progress.cursor || seq > last_seq)
        throw new Error("Invalid npm change-feed entry.");
      if (seq <= progress.target && tracked.has(id.toLowerCase()))
        Object.defineProperty(progress.changed, id.toLowerCase(), {
          value: seq,
          configurable: true,
          enumerable: true,
          writable: true,
        });
    }
    // The replication service may coalesce multiple revisions beyond the pinned watermark.
    progress.cursor = results.length < 10_000 ? progress.target : Math.min(last_seq, progress.target);
    await save(stateFile, progress);
  }

  const context: ImporterContext = {
    now,
    async fetchText(url, options) {
      const address = new URL(url);
      if (address.origin !== registry && address.origin !== downloads)
        throw new Error(`Unexpected npm importer URL: ${url}`);
      const key = digest(url);
      const file = join(directory, key);
      const entry = await readJson<Entry>(file);
      const packageRoute = address.origin === registry;
      const latest = packageRoute && address.pathname.endsWith("/latest");
      const name = decodeURIComponent(address.pathname.slice(1, latest ? -7 : undefined)).toLowerCase();
      const seq = Object.hasOwn(progress.changed, name) ? progress.changed[name]! : 0;
      const rotation = Number.parseInt(key.slice(0, 6), 16) % rotationWeeks;
      const rotate =
        entry &&
        entry.week < progress.week &&
        (progress.week % rotationWeeks === rotation || progress.week - entry.week >= rotationWeeks);
      if (entry && (!packageRoute || (entry.cursor >= seq && !rotate))) {
        if (entry.status === 404) throw new ImporterError(`GET ${url} failed: HTTP 404`);
        return JSON.stringify(entry.fields);
      }
      const response = await request(url, options?.accept, true);
      const fields =
        response.status === 404
          ? undefined
          : packageRoute
            ? { ...lifecycleFields(response.body, latest), url, upstreamSha256: digest(response.body) }
            : JSON.parse(response.body);
      const metadata =
        response.status === 404 || !packageRoute ? undefined : (JSON.parse(response.body) as NpmPackument);
      const modified = metadata?.time?.modified ?? metadata?.modified;
      const observed: Entry = {
        url,
        sha256: digest(response.body),
        ...(modified !== undefined && { modified }),
        cursor: progress.target,
        week: progress.week,
        status: response.status,
        fields,
      };
      if (packageRoute && !tracked.has(name)) {
        await appendFile(trackedFile, `${name}\n`);
        tracked.add(name);
      }
      await save(file, observed);
      if (response.status === 404) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      return JSON.stringify(fields);
    },
  };
  return context;
}
