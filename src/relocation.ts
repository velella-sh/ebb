/** Bounded, offline traversal of evidenced package relocations. */
import type { RelocationHop, RelocationPath, ReplacementItem } from "./domain.js";

const MAX_RELOCATION_HOPS = 8;

export interface RelocationStep {
  item: ReplacementItem;
  version: string;
  pom: string;
}

/** Follows evidenced relocations from `from` until no further one applies, a package repeats or the bound is hit. */
export function followRelocations(
  from: { purl: string; version: string },
  step: (purl: string, version: string) => RelocationStep | "missing-pom" | undefined,
): { item: ReplacementItem | undefined; path: RelocationPath } {
  const hops: RelocationHop[] = [];
  const visited = new Set([`${from.purl}@${from.version}`]);
  let { purl, version } = from;
  let item: ReplacementItem | undefined;
  let stop: RelocationPath["stop"] = "depth-limit";
  while (hops.length < MAX_RELOCATION_HOPS) {
    const next = step(purl, version);
    if (next === undefined || next === "missing-pom") {
      stop = next ?? "resolved";
      break;
    }
    item = next.item;
    hops.push({ from: `${purl}@${version}`, to: `${item.purl}@${next.version}`, pom: next.pom });
    ({ purl } = item);
    version = next.version;
    if (visited.has(`${purl}@${version}`)) {
      stop = "cycle";
      break;
    }
    visited.add(`${purl}@${version}`);
  }
  return { item, path: { hops, stop } };
}
