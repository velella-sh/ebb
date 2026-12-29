/** The data file of the dependency X-ray page: gzip JSON, so the reader's browser holds the whole npm graph. */
export interface XrayData {
  schemaVersion: "ebb.xray.v1";
  /** UTC day of the registry crawl. */
  asOf: string;
  names: string[];
  /** Name index, version, state (an index of STATES), 1 when the dependencies are unknown, then child releases. */
  releases: [number, string, number, number, ...number[]][];
  /** The release resolved for each crawled package name. */
  roots: number[];
}

export const STATES = ["current", "quiet", "superseded"] as const;
