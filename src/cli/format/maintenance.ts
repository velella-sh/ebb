import type { UnmaintainedEvidence } from "../../data-update/unmaintained.js";

function describe(item: UnmaintainedEvidence): string {
  if (item.kind === "publication-inactive") return `no publication since ${item.lastPublishedAt}`;
  return item.kind === "repository-archived" ? "repository is archived" : "registry marks the package abandoned";
}

/** One line per observation, worded as in ELF-COMPONENT-08. It never names a lifecycle event. */
export function maintenanceLines(evidence: readonly UnmaintainedEvidence[] = []): string[] {
  return evidence.map(
    (item) =>
      `Maintenance signal: ${describe(item)} (${item.confidence} confidence, observed ${item.observedAt}) ${item.source.url}`,
  );
}
