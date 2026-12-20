import { type CheckAllEntry, type CheckAllItem, type CheckAllSummary, checkAll } from "../check-all.js";
import type { EbbInstance } from "../create.js";
import { type EolPrediction } from "../predict.js";
import { type ReadSbomOptions, type SbomComponent, type SbomReadResult, readSbom } from "./read.js";
import { releaseOf } from "./model.js";
import { predictionFor } from "./predictions.js";

export interface CheckSbomOptions extends ReadSbomOptions {
  /** Use a caller-owned, offline Ebb instance. Predictions come from the packaged table and are omitted for it. */
  readonly ebb?: Pick<EbbInstance, "checkAll">;
}

/** A component paired with the lifecycle verdict computed for it. */
export interface CheckedSbomComponent {
  /** The component exactly as {@link readSbom} found it, including its JSON locations. */
  readonly component: SbomComponent;
  /** Canonical Package URL that was checked. Absent when the component has no usable identity. */
  readonly purl?: string;
  /** Release that was checked. Absent when the component has no usable identity. */
  readonly release?: string;
  /** Lifecycle verdict, or an error entry. Absent when the component has no usable identity. */
  readonly result?: CheckAllEntry;
  /** Planning estimate from the packaged prediction table, when one applies. */
  readonly prediction?: EolPrediction;
}

export interface SbomCheckResult {
  readonly format: SbomReadResult["format"];
  readonly specVersion: string;
  /** One entry per component, in document order. */
  readonly components: readonly CheckedSbomComponent[];
  /** Counts over the components that were checked. */
  readonly summary: CheckAllSummary;
  /** Components with a missing, invalid or inconsistent Package URL or version. They were not checked. */
  readonly unidentified: readonly SbomComponent[];
}

/**
 * Check every identifiable component of a supported JSON SBOM with `checkAll` and keep each result
 * attached to its source component and JSON location.
 */
export function checkSbom(input: unknown, options: CheckSbomOptions = {}): SbomCheckResult {
  const read = readSbom(input, options.format ? { format: options.format } : {});
  const identified: { component: SbomComponent; purl: string; release: string }[] = [];
  const unidentified: SbomComponent[] = [];
  for (const component of read.components) {
    const identity = releaseOf(component.purl, component.version);
    if (identity) identified.push({ component, purl: identity.canonical, release: identity.release });
    else unidentified.push(component);
  }
  const items: CheckAllItem[] = identified.map(({ purl, release }) => ({ purl, version: release }));
  const { results, summary } = options.ebb ? options.ebb.checkAll(items) : checkAll(items);
  const byComponent = new Map(identified.map((entry, index) => [entry.component, { entry, result: results[index]! }]));
  const components = read.components.map((component): CheckedSbomComponent => {
    const found = byComponent.get(component);
    if (!found) return { component };
    const prediction = predictionFor(
      { canonical: found.entry.purl, release: found.entry.release },
      options.ebb !== undefined,
      true,
    );
    return {
      component,
      purl: found.entry.purl,
      release: found.entry.release,
      result: found.result,
      ...(prediction ? { prediction } : {}),
    };
  });
  return { format: read.format, specVersion: read.specVersion, components, summary, unidentified };
}
