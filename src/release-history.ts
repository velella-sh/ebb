import { readFileSync } from "node:fs";
import { findPackageFileSync } from "./package-files.js";
import { registeredRuleAlias } from "./purl-alias.js";
import type { ReleaseSource } from "./release-metadata.js";

/** A project release line as recorded by its publisher or package registry. */
export interface ReleaseHistoryLine {
  readonly id: string;
  /** First release version present in the cited source. */
  readonly first: string;
  /** Highest stable version in this line present in the cited source. */
  readonly latest?: string;
}

/** Release publication history. Lifecycle dates and support status come from rules. */
export interface ReleaseHistory {
  readonly source: ReleaseSource;
  readonly archives?: readonly ReleaseSource[];
  readonly lines: readonly ReleaseHistoryLine[];
  readonly gap?: string;
}

/** Optional version metadata attached to a product. */
export interface ProductReleaseHistory {
  readonly history?: ReleaseHistory;
  /** Documented command for querying the installed version, displayed as text. */
  readonly versionCommand?: string;
  readonly versionCommandSource?: ReleaseSource;
}

interface ProductHistoryRow extends ProductReleaseHistory {
  readonly purls: readonly string[];
}

let products: ReadonlyMap<string, ProductHistoryRow> | undefined;

/** @internal Resolve metadata by normalized product identity without making a network request. */
export function releaseHistoryFor(purl: string | null, asOf?: string): ProductReleaseHistory {
  if (purl === null) return {};
  products ??= new Map(
    (
      JSON.parse(
        readFileSync(findPackageFileSync("registry/tables/release-history.json", import.meta.url), "utf8"),
      ) as { products: ProductHistoryRow[] }
    ).products.flatMap((row) => row.purls.map((identity) => [identity, row] as const)),
  );
  const row = products.get(purl) ?? products.get(registeredRuleAlias(purl) ?? "");
  if (!row) return {};
  const { history, versionCommand, versionCommandSource } = row;
  // The import is a snapshot. Older as-of queries cannot safely infer which version was latest.
  return structuredClone({
    ...(history && (asOf === undefined || history.source.accessedAt <= asOf) ? { history } : {}),
    ...(versionCommand && versionCommandSource && (asOf === undefined || versionCommandSource.accessedAt <= asOf)
      ? { versionCommand, versionCommandSource }
      : {}),
  });
}
