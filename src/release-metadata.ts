import { readFileSync } from "node:fs";
import { findPackageFileSync } from "./package-files.js";
import { isIsoDate } from "./registry.js";

export interface ReleaseSource {
  readonly url: string;
  readonly accessedAt: string;
}

/** A registry-published number, with the window it covers and the day it was read. */
export interface ReleaseUsage {
  readonly metric: "downloads";
  /** `package` counts every version of the package together. */
  readonly scope: "package" | "version";
  readonly value: number;
  /** Inclusive UTC calendar days the number covers. */
  readonly period: { readonly start: string; readonly end: string };
  readonly observedAt: string;
  readonly source: ReleaseSource;
}

export interface ReleaseRow {
  readonly purl: string;
  readonly source: ReleaseSource;
  readonly releases: readonly { readonly version: string; readonly releasedAt: string }[];
  readonly usage?: ReleaseUsage;
}

export interface ReleaseMetadataOptions {
  /** UTC calendar day (YYYY-MM-DD) to measure age at. Defaults to today in UTC. */
  readonly asOf?: string;
}

export type ReleaseMetadataResult =
  | { readonly status: "unknown" }
  | {
      readonly status: "known";
      readonly purl: string;
      readonly version: string;
      /** UTC calendar day the registry recorded for the version's first publication. */
      readonly releasedAt: string;
      readonly asOf: string;
      /** Whole days from `releasedAt` to `asOf`; null when `asOf` is before the release. */
      readonly ageDays: number | null;
      readonly source: ReleaseSource;
      /** Absent when the registry publishes no usage number. */
      readonly usage?: ReleaseUsage;
    };

let rows: Map<string, ReleaseRow> | undefined;

function table(): Map<string, ReleaseRow> {
  rows ??= new Map(
    (
      JSON.parse(
        readFileSync(findPackageFileSync("registry/tables/release-metadata.json", import.meta.url), "utf8"),
      ) as { rows: ReleaseRow[] }
    ).rows.map((row) => [row.purl, row]),
  );
  return rows;
}

/** Whole days between two UTC calendar days; negative when `to` is before `from`. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/**
 * Release date, age and optional usage for one npm or PyPI version. Versions or packages the table does not
 * cover return `{ status: "unknown" }`; they are never estimated. The table loads on first use.
 */
export function releaseMetadata(
  purl: string,
  version: string,
  options: ReleaseMetadataOptions = {},
): ReleaseMetadataResult {
  const asOf = options.asOf ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(asOf)) throw new TypeError(`asOf must be a YYYY-MM-DD calendar day, received "${asOf}".`);
  const row = table().get(purl.toLowerCase());
  const release = row?.releases.find((entry) => entry.version === version);
  if (!row || !release) return { status: "unknown" };
  const age = daysBetween(release.releasedAt, asOf);
  return {
    status: "known",
    purl: row.purl,
    version,
    releasedAt: release.releasedAt,
    asOf,
    ageDays: age < 0 ? null : age,
    source: row.source,
    ...(row.usage ? { usage: row.usage } : {}),
  };
}
