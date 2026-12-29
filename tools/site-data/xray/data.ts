/** Every tree of one UTC day. */
export interface XraySnapshot {
  asOf: string;
  /** Name index, version, state (an index of STATES), 1 when the dependencies are unknown, then child releases. */
  releases: [number, string, number, number, ...number[]][];
  /** The release resolved for each crawled package name. */
  roots: number[];
  /** Releases with a declared dependency the crawl cannot resolve. Only the newest day of a current build has it. */
  partial?: number[];
}

/** The data file of the dependency X-ray page: gzip JSON, so the reader's browser holds the whole npm graph.
 * Its own day is the day of the registry crawl. */
export interface XrayData extends XraySnapshot {
  schemaVersion: "ebb.xray.v1";
  names: string[];
  /** The same trees on 1 January of earlier years, oldest first. */
  past?: XraySnapshot[];
}

export const STATES = ["current", "quiet", "superseded"] as const;
