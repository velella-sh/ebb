import { interval } from "../precision/sample.js";
import type { Report } from "../precision/report.js";
import type { budget } from "./budget.js";

const minimumPrecision = 0.9;

export function precisionGate(history: Report[], owner: string) {
  const groups = history.flatMap((r) => r.groups.filter((g) => g.importer === owner && g.size));
  const latest = groups.at(-1);
  if (!latest || owner === "manual" || owner === "contrib") return;
  // Retain a stronger historical lower bound after four independent weeks.
  const baseline = groups.slice(0, 4);
  const n = baseline.reduce((sum, g) => sum + g.size, 0);
  const successes = baseline.reduce((sum, g) => sum + g.size - g.disagreements.length - g.unverified.length, 0);
  const threshold = groups.length > 4 ? Math.max(minimumPrecision, interval(successes, n)[0]!) : minimumPrecision;
  return { threshold, paused: latest.precision < threshold };
}

export function holdAdditions(history: Report[], owner: string, limited: ReturnType<typeof budget>) {
  if (precisionGate(history, owner)?.paused) {
    const claims = limited.supportContext?.added ?? [];
    limited.carried.added = (limited.carried.added ?? 0) + limited.batch.added.length + claims.length;
    limited.batch.added = [];
    if (limited.supportContext) limited.supportContext.added = [];
  }
}
