import type { UnmaintainedEvidence } from "./data-update/unmaintained.js";
import { EbbError } from "./errors.js";
import { isIsoDate } from "./registry.js";

/** A package-wide assessment, independent of lifecycle and release-line status. */
export type PackageMaintenance = "finished" | "abandoned" | "unknown";

/** A recorded package-wide observation. Supply only evidence about the package being assessed. */
export type PackageMaintenanceEvidence =
  | UnmaintainedEvidence
  | (Pick<UnmaintainedEvidence, "observedAt" | "source"> & {
      kind: "feature-complete-with-maintenance" | "maintainer-ended-maintenance";
    });

/**
 * Classifies recorded evidence offline. Silence, repository archival alone and conflicting
 * declarations yield unknown. Evidence observed after the optional UTC day is ignored.
 */
export function classifyPackageMaintenance(
  evidence: readonly PackageMaintenanceEvidence[],
  options: { asOf?: string } = {},
): PackageMaintenance {
  const { asOf } = options;
  if (asOf !== undefined && !isIsoDate(asOf)) {
    throw new EbbError("invalid-date", "options.asOf must be a UTC day written as YYYY-MM-DD.");
  }

  let finished = false;
  let abandoned = false;
  for (const observation of evidence) {
    if (!isIsoDate(observation.observedAt) || (asOf !== undefined && observation.observedAt > asOf)) continue;
    if (observation.kind === "feature-complete-with-maintenance") finished = true;
    if (observation.kind === "registry-abandoned" || observation.kind === "maintainer-ended-maintenance") {
      abandoned = true;
    }
  }

  if (finished === abandoned) return "unknown";
  return finished ? "finished" : "abandoned";
}
