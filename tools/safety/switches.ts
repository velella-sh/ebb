import { policy } from "./budget.js";

export interface ImporterSwitch {
  status: "on" | "off";
  reason: string;
  day: string;
  failures: number;
  cleanRuns: number;
  rollback?: string;
  precisionDay?: string;
}

export function nextSwitch(
  previous: ImporterSwitch | undefined,
  day: string,
  clean: boolean | undefined,
  rollback?: string,
): ImporterSwitch {
  const current = previous ?? { status: "on", reason: "initial", day, failures: 0, cleanRuns: 0 };
  if (rollback && rollback !== current.rollback)
    return { status: "off", reason: "data rollback", day, failures: 0, cleanRuns: 0, rollback };
  if (clean === undefined) return current;
  if (current.status === "off") {
    const cleanRuns = clean ? current.cleanRuns + 1 : 0;
    return cleanRuns >= policy.cleanDryRuns
      ? { ...current, status: "on", reason: "two clean dry runs", day, failures: 0, cleanRuns: 0 }
      : { ...current, cleanRuns };
  }
  const failures = clean ? 0 : current.failures + 1;
  return failures >= policy.failedRuns
    ? { ...current, status: "off", reason: "three failed runs", day, failures, cleanRuns: 0 }
    : { ...current, failures };
}
