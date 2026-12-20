import type { Result } from "../result.js";

/** Evidence about the latest release at the time the registry was read. */
export interface RuntimeSupport {
  /** Versionless package URL. */
  purl: string;
  /** Release selected by the registry. */
  latest: string;
  /** Runtime package URL. */
  runtime: string;
  /** Registry declaration and observation day. */
  source: { url: string; accessedAt: string };
  /** Original release constraint, when declared. */
  constraint?: string;
  /** Runtime release inventory. */
  history?: { url: string; accessedAt: string };
  /** One compatible witness or the complete set of admitted ended lines. */
  lines?: {
    version: string;
    ruleId: string;
    vers: string;
    deadline: string;
    source: { url: string; accessedAt: string };
  }[];
}

/** @internal */
export const loadedRuntimeSupport = new Map<string, readonly RuntimeSupport[]>();

/** Snapshot only. A later deadline cannot establish which package is latest in the future. */
export function checkRuntimeSupport(
  row: RuntimeSupport | undefined,
  asOf?: string,
): Pick<Result, "runtimeSupport" | "stranded" | "runtimeStatus"> {
  if (!row || (asOf && row.source.accessedAt > asOf)) return {};
  const status =
    !row.constraint || !row.lines?.length
      ? "no-data"
      : row.lines.some((line) => line.deadline > row.source.accessedAt)
        ? "compatible"
        : "stranded";
  return {
    runtimeSupport: structuredClone(row),
    ...(status === "stranded" && { stranded: true as const }),
    runtimeStatus: status,
  };
}
