/** Whether a release line still releases. Independent of the lifecycle status. */
export type LineState = "active" | "quiet" | "superseded";

/** The state of one release line on the day it was observed. */
export interface ReleaseLineState {
  /** Versionless package URL.
   * @experimental
   */
  purl: string;
  /** Major version, or `0.minor` below 1.0.
   * @experimental
   */
  line: string;
  /** Activity of the line on the observation day.
   * @experimental
   */
  state: LineState;
  /** UTC day of the newest release in the line.
   * @experimental
   */
  date: string;
  /** Registry page of that release.
   * @experimental
   */
  url: string;
  /** UTC day the state was derived.
   * @experimental
   */
  observed: string;
}

/** The release line a version belongs to: its major, or `0.minor` below 1.0. */
export function releaseLineOf(version: string): string | undefined {
  const match = /^v?(\d+)(?:\.(\d+))?/u.exec(version);
  if (!match) return;
  return match[1] === "0" ? `0.${match[2] ?? "0"}` : match[1];
}

/** @internal An `asOf` before the observation gets no state. */
export function checkLineState(
  rows: readonly ReleaseLineState[] | undefined,
  purl: string | undefined,
  version: string,
  asOf?: string,
): { lineState?: ReleaseLineState } {
  const line = releaseLineOf(version);
  // shortcut: linear search per check; index by purl if callers pass a whole registry to many checks.
  const row = rows?.find((entry) => entry.purl === purl && entry.line === line);
  return row && !(asOf && row.observed > asOf) ? { lineState: { ...row } } : {};
}
