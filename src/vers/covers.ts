import type { VersRange } from "../vers.js";

/** Determine whether a VERS range covers an open interval immediately after the boundary. */
export function coversAfter(range: VersRange, compare: (a: string, b: string) => number, boundary?: string): boolean {
  let covered: boolean | undefined;
  for (const { comparator, version } of range.constraints) {
    if (comparator === "=" || comparator === "!=") continue;
    const lower = comparator.startsWith(">");
    covered ??= !lower;
    if (boundary === undefined || compare(version, boundary) > 0) break;
    covered = lower;
  }
  return covered ?? range.constraints.every(({ comparator }) => comparator === "!=");
}
