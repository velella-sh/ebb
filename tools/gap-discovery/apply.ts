import { readFileSync } from "node:fs";
import type { Candidate } from "./route.js";

export const candidatesFile = "metrics/coverage/gap-candidates.jsonl";
export interface Tracked extends Candidate {
  since: string;
  outcome: "pending" | "drafted" | "no-event" | "failing";
  failures: number;
  active: boolean;
  lastAttempt?: string;
  /** Workflow run that produced the latest evidence. */
  run?: string;
  /** Why the latest check could not answer. */
  reason?: string;
}
export function readCandidates(): Tracked[] {
  return readFileSync(candidatesFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Tracked);
}

// A no-event or failing answer is final. A draft is sent again until the registry covers it.
// shortcut: a later deprecation of a no-event package is only seen by the importer's own selection; add an expiry when one is missed.
export function additionalNames(id: string, rows: Tracked[]) {
  const open = rows.filter(
    (row) => row.active && row.importer === id && (row.outcome === "pending" || row.outcome === "drafted"),
  );
  return [...new Set(open.map((row) => row.name))].sort();
}

export interface Observation {
  importer: string;
  observedAt: string;
  outcomes: Record<string, "drafted" | "no-event" | "failed">;
  run?: string;
  /** The importer note behind each failed outcome. */
  reasons?: Record<string, string>;
}
export function apply(candidates: Candidate[], previous: Tracked[], observations: Observation[], asOf: string) {
  const current = new Map(previous.map((row) => [row.purl, { ...row, active: false }]));
  for (const candidate of candidates) {
    const prior = current.get(candidate.purl);
    current.set(
      candidate.purl,
      prior
        ? { ...prior, ...candidate, active: true }
        : { ...candidate, active: true, since: asOf, outcome: "pending", failures: 0 },
    );
  }
  for (const observation of [...observations].sort((a, b) => a.observedAt.localeCompare(b.observedAt))) {
    for (const [purl, result] of Object.entries(observation.outcomes)) {
      const row = current.get(purl);
      if (
        !row ||
        row.importer !== observation.importer ||
        row.outcome !== "pending" ||
        observation.observedAt < row.since ||
        observation.observedAt > asOf ||
        (row.lastAttempt && observation.observedAt <= row.lastAttempt)
      )
        continue;
      row.lastAttempt = observation.observedAt;
      if (observation.run) row.run = observation.run;
      if (result === "failed") {
        const reason = observation.reasons?.[purl];
        if (reason) row.reason = reason;
        if (++row.failures >= 3) row.outcome = "failing";
      } else {
        row.outcome = result;
        delete row.reason;
      }
    }
  }
  return [...current.values()].sort((a, b) => (a.purl < b.purl ? -1 : a.purl > b.purl ? 1 : 0));
}
