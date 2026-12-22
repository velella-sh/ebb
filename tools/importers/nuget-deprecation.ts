import { setTimeout as sleep } from "node:timers/promises";
import { formatVers, validateVersVersions, versionScheme } from "../../src/vers.js";
import type { VersConstraint } from "../../src/vers.js";
import { ImporterError, fetchJson } from "./types.js";
import type { FetchOptions, ImporterContext } from "./types.js";

const NUGET_REGISTRATION_BASE = "https://api.nuget.org/v3/registration5-gz-semver2";
export const NUGET_PACKAGE_ID = /^[a-z0-9_][a-z0-9_.-]*$/i;
const compare = versionScheme("nuget").compare;
const reasonNames = { criticalbugs: "CriticalBugs", legacy: "Legacy", other: "Other" } as const;

export type NuGetReason = (typeof reasonNames)[keyof typeof reasonNames];

export interface Deprecation {
  reasons: NuGetReason[];
  message?: string;
  alternatePackage?: { id: string; range?: string };
}

interface Version {
  version: string;
  stable: boolean;
  source: string;
  deprecation?: Deprecation;
}

export interface DeprecatedRange extends Deprecation {
  versions: string[];
  vers: string;
}

export interface NuGetObservation {
  id: string;
  ranges: Pick<DeprecatedRange, "versions" | "reasons" | "alternatePackage">[];
}

export interface NuGetObservationSample {
  selectionDate: string;
  observations: NuGetObservation[];
}

interface RegistrationItem {
  catalogEntry?: { version?: unknown; listed?: unknown; deprecation?: unknown };
}

export interface RegistrationPage {
  items?: RegistrationItem[];
  "@id"?: string;
}

export function registrationUrl(id: string): string {
  if (!NUGET_PACKAGE_ID.test(id)) throw new Error(`Invalid NuGet package ID: ${id}`);
  return `${NUGET_REGISTRATION_BASE}/${id.toLowerCase()}/index.json`;
}

/**
 * Canonical identity for a NuGet version. The scheme compares 1.0, 1.0.0 and 1.0.0.0 as equal, ignores build
 * metadata and folds case in pre-release labels, so a key must do the same.
 */
export function normalizeNugetVersion(version: string): string {
  compare(version, version);
  const match =
    /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?\s*$/u.exec(
      version,
    );
  if (!match) throw new Error(`Invalid NuGet version: ${version}`);
  const [, major, minor, patch, revision, release] = match;
  const numbers = [major, minor, patch, revision].map((part) => BigInt(part ?? 0).toString());
  const label = release
    ?.split(".")
    .map((part) => (/^\d+$/u.test(part) ? BigInt(part).toString() : part.toLowerCase()))
    .join(".");
  return `${numbers.join(".")}${label ? `-${label}` : ""}`;
}

export function deprecationOf(value: unknown): Deprecation | undefined {
  if (typeof value !== "object" || value === null) return;
  const raw = value as { reasons?: unknown; message?: unknown; alternatePackage?: { id?: unknown; range?: unknown } };
  if (!Array.isArray(raw.reasons) || !raw.reasons.some((reason) => typeof reason === "string" && reason.trim())) {
    throw new Error("NuGet deprecation metadata has no reasons.");
  }
  const reasons = [
    ...new Set(
      raw.reasons.flatMap((reason) => {
        if (typeof reason !== "string") return [];
        const key = reason.toLowerCase();
        return Object.hasOwn(reasonNames, key) ? [reasonNames[key as keyof typeof reasonNames]] : [];
      }),
    ),
  ].sort();
  const id = raw.alternatePackage?.id;
  const range = raw.alternatePackage?.range;
  const message = typeof raw.message === "string" ? raw.message.trim() : "";
  return {
    reasons: reasons.length ? reasons : ["Other"],
    ...(message ? { message } : {}),
    ...(typeof id === "string" && id.trim()
      ? {
          alternatePackage: {
            id: id.trim(),
            ...(range === undefined ? {} : { range: typeof range === "string" ? range.trim() : "" }),
          },
        }
      : {}),
  };
}

// Follow discovered links on NuGet's official host, independently of the page path shape.
export async function pageItems(context: ImporterContext, page: RegistrationPage, root: string, options: FetchOptions) {
  if (Array.isArray(page.items)) return { items: page.items, source: root };
  if (!page["@id"]) throw new Error(`Missing linked page for ${root}`);
  const url = new URL(page["@id"]);
  if (!url.href.startsWith(root.slice(0, -"index.json".length) + "page/") || url.username || url.password) {
    throw new Error(`Unexpected NuGet registration page: ${url.href}`);
  }
  const response = await fetchJson<RegistrationPage>(context, url.href, options);
  if (!Array.isArray(response.items)) throw new Error(`Missing items in NuGet registration page: ${url.href}`);
  return { items: response.items, source: url.href };
}

export async function nugetVersions(context: ImporterContext, id: string): Promise<Version[]> {
  const root = registrationUrl(id);
  try {
    return await readNugetVersions(context, id, root, { redirect: "error" });
  } catch (error) {
    const pagePrefix = root.slice(0, -"index.json".length) + "page/";
    if (
      !(error instanceof ImporterError) ||
      !error.message.startsWith(`GET ${pagePrefix}`) ||
      !error.message.endsWith(" failed: HTTP 404")
    )
      throw error;
    // NuGet can replace the last page when its version range grows.
    return readNugetVersions(context, id, root, { redirect: "error", refresh: true });
  }
}

async function readNugetVersions(
  context: ImporterContext,
  id: string,
  root: string,
  options: FetchOptions,
): Promise<Version[]> {
  const index = await fetchJson<{ items?: RegistrationPage[] }>(context, root, options);
  if (!Array.isArray(index.items)) throw new Error(`Missing NuGet registration pages: ${root}`);
  const versions: Version[] = [];
  for (const page of index.items) {
    const { items, source } = await pageItems(context, page, root, options);
    for (const { catalogEntry } of items) {
      if (
        !catalogEntry ||
        typeof catalogEntry.version !== "string" ||
        (catalogEntry.listed !== undefined && typeof catalogEntry.listed !== "boolean")
      ) {
        throw new Error(`Invalid NuGet registration entry: ${root}`);
      }
      if (catalogEntry.listed === false) continue;
      const { version } = catalogEntry;
      compare(version, version);
      const stable = !version.split("+", 1)[0]?.includes("-");
      const deprecation = deprecationOf(catalogEntry.deprecation);
      versions.push({ version, stable, source, ...(deprecation ? { deprecation } : {}) });
    }
  }
  versions.sort((a, b) => compare(a.version, b.version));
  for (const [index, entry] of versions.entries()) {
    const prior = versions[index - 1];
    if (prior && compare(prior.version, entry.version) === 0)
      throw new Error(`Duplicate NuGet version: ${id} ${entry.version}`);
  }
  return versions;
}

/** Read a cohort in input order while pacing all registration pages, including linked pages. */
export async function scanNugetRegistrations<T>(
  context: ImporterContext,
  ids: readonly string[],
  project: (id: string, versions: Version[]) => T,
  allowDeleted = false,
): Promise<T[]> {
  const results: T[] = [];
  let nextRequest = 0;
  const pacedContext: ImporterContext = {
    now: context.now,
    async fetchText(url, options) {
      const start = Math.max(Date.now(), nextRequest);
      nextRequest = start + 100;
      if (start > Date.now()) await sleep(start - Date.now());
      return context.fetchText(url, options);
    },
  };
  const batchSize = ids.length > 100 ? 24 : 1;
  for (let index = 0; index < ids.length; index += batchSize) {
    const batch = await Promise.all(
      ids.slice(index, index + batchSize).map(async (id) => {
        const versions = await nugetVersions(batchSize === 1 || allowDeleted ? context : pacedContext, id).catch(
          (error: unknown) => {
            if (
              allowDeleted &&
              error instanceof ImporterError &&
              error.message === `GET ${registrationUrl(id)} failed: HTTP 404`
            )
              return [];
            throw error;
          },
        );
        return project(id, versions);
      }),
    );
    results.push(...batch);
  }
  return results;
}

export function metadataKey(info: Deprecation): string {
  const alternate = info.alternatePackage;
  return JSON.stringify([
    info.reasons,
    info.message?.replace(/\s+/gu, " "),
    alternate?.id.toLowerCase(),
    alternate?.range,
  ]);
}

export interface GroupableVersion {
  version: string;
  stable: boolean;
  /** An unlisted version is never deprecated and separates runs. */
  listed: boolean;
  deprecation?: Deprecation;
}

/** Group consecutive listed versions with identical reasons, message and alternate metadata. */
export function groupDeprecatedVersions(versions: readonly GroupableVersion[]): DeprecatedRange[] {
  const majors = new Map<number, { stable: number; deprecated: number }>();
  const majorOf = (version: string) => Number(/^v?(\d+)/iu.exec(version)?.[1]);
  for (const entry of versions) {
    if (!entry.listed || !entry.stable) continue;
    const major = majorOf(entry.version);
    const counts = majors.get(major) ?? { stable: 0, deprecated: 0 };
    counts.stable++;
    if (entry.deprecation) counts.deprecated++;
    majors.set(major, counts);
  }
  const ranges: DeprecatedRange[] = [];
  let previous: DeprecatedRange | undefined;
  let previousMajor: number | undefined;
  for (const entry of versions) {
    if (!entry.listed) {
      previous = undefined;
      previousMajor = undefined;
      continue;
    }
    const info = entry.deprecation;
    const criticalOnly = info?.reasons.length === 1 && info.reasons[0] === "CriticalBugs";
    const major = majorOf(entry.version);
    const counts = majors.get(major);
    const qualifies = info && (!criticalOnly || (counts && counts.stable > 1 && counts.stable === counts.deprecated));
    if (!qualifies || !info) {
      previous = undefined;
      continue;
    }
    const group =
      previous && metadataKey(previous) === metadataKey(info) && (!criticalOnly || major === previousMajor)
        ? previous
        : undefined;
    if (!entry.stable) {
      // A prerelease with different evidence separates stable runs. A matching prerelease cannot extend them.
      previous = group;
      continue;
    }
    if (!group) {
      previous = { ...info, versions: [entry.version], vers: "" };
      ranges.push(previous);
    } else {
      group.versions.push(entry.version);
    }
    previousMajor = major;
  }
  const completeRanges = ranges.filter((range) => {
    if (range.reasons.length !== 1 || range.reasons[0] !== "CriticalBugs") return true;
    return range.versions.length === majors.get(majorOf(range.versions[0]!))?.stable;
  });
  for (const range of completeRanges) {
    const first = range.versions[0]!;
    const last = range.versions.at(-1)!;
    range.vers = vers(
      compare(first, last) === 0
        ? [{ comparator: "=", version: first }]
        : [
            { comparator: ">=", version: first },
            { comparator: "<=", version: last },
          ],
    );
  }
  return completeRanges;
}

export function deprecatedRanges(versions: readonly Version[]): DeprecatedRange[] {
  return groupDeprecatedVersions(
    versions.map(({ version, stable, deprecation }) => ({
      version,
      stable,
      listed: true,
      ...(deprecation ? { deprecation } : {}),
    })),
  );
}

function vers(constraints: VersConstraint[]): string {
  const range = formatVers({ scheme: "nuget", all: constraints.length === 0, constraints });
  validateVersVersions(range);
  return range;
}

/** NuGet alternates use dependency ranges. Return no range when the publisher's syntax cannot be represented. */
export function alternateVers(value: string): string | undefined {
  const raw = value.trim();
  try {
    if (raw === "*") return vers([]);
    const exact = /^\[([^,\[\]()]*)\]$/u.exec(raw);
    if (exact) return vers([{ comparator: "=", version: exact[1]!.trim() }]);
    const interval = /^([[(])([^,\[\]()]*),([^,\[\]()]*)([\])])$/u.exec(raw);
    if (!interval) return vers([{ comparator: ">=", version: raw }]);
    const low = interval[2]!.trim();
    const high = interval[3]!.trim();
    const lowerInclusive = interval[1] === "[";
    const upperInclusive = interval[4] === "]";
    if ((!low && lowerInclusive) || (!high && upperInclusive)) return;
    if (low && high) {
      const order = compare(low, high);
      if (order > 0) return;
      if (order === 0) return lowerInclusive && upperInclusive ? vers([{ comparator: "=", version: low }]) : undefined;
    }
    return vers([
      ...(low ? [{ comparator: lowerInclusive ? ">=" : ">", version: low } as const] : []),
      ...(high ? [{ comparator: upperInclusive ? "<=" : "<", version: high } as const] : []),
    ]);
  } catch {
    return;
  }
}
