import { interval } from "../precision/sample.js";
import type { Report } from "../precision/report.js";
import type { budget } from "./budget.js";

// Freeze the lower 95% Wilson bound from the first four weekly samples.
export function holdAdditions(history: Report[], owner: string, limited: ReturnType<typeof budget>) {
  const groups = history.flatMap((r) => r.groups.filter((g) => g.importer === owner));
  if (groups.length <= 4) return;
  const baseline = groups.slice(0, 4);
  const n = baseline.reduce((sum, g) => sum + g.size, 0);
  const successes = baseline.reduce((sum, g) => sum + g.size - g.disagreements.length - g.unverified.length, 0);
  const threshold = interval(successes, n)[0]!;
  if (groups.at(-1)!.precision < threshold) {
    limited.carried.added = (limited.carried.added ?? 0) + limited.batch.added.length;
    limited.batch.added = [];
  }
}
