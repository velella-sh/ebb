import type { EvidenceSource } from "../domain.js";
import type { RegistryV2Rule } from "../registry.js";

/** Evidence of maintenance status observed at an identified source. */
export type UnmaintainedEvidence = {
  observedAt: string;
  source: EvidenceSource & { accessedAt: string };
} & (
  | { kind: "repository-archived" | "registry-abandoned"; confidence: "confirmed" }
  | { kind: "publication-inactive"; confidence: "low"; lastPublishedAt: string; thresholdDays: number }
);

/** Package-wide observations, independent of the existence of a lifecycle rule. */
export interface UnmaintainedPackage {
  purl: string;
  evidence: UnmaintainedEvidence[];
}

export function publicationAge(lastPublishedAt: string, observedAt: string): number {
  return (Date.parse(observedAt) - Date.parse(lastPublishedAt)) / 86_400_000;
}

export function visibleUnmaintained(
  observations: Iterable<UnmaintainedEvidence>,
  asOf?: string,
): { unmaintainedEvidence?: UnmaintainedEvidence[] } {
  const evidence = new Map<string, UnmaintainedEvidence>();
  for (const item of observations) {
    if (asOf !== undefined && item.observedAt > asOf) continue;
    const key = JSON.stringify([item.kind, item.source.url]);
    const previous = evidence.get(key);
    if (previous === undefined || previous.observedAt < item.observedAt) evidence.set(key, item);
  }
  return evidence.size ? { unmaintainedEvidence: structuredClone([...evidence.values()]) } : {};
}

/** @internal Package-wide observations loaded with the current registry snapshot. */
export const loadedUnmaintained = new Map<string, readonly UnmaintainedPackage[]>();

/** @internal Merge package-wide observations with signals on matching rules. */
export function checkUnmaintained(
  evidence: readonly UnmaintainedEvidence[] = [],
  rules: readonly Pick<RegistryV2Rule, "unmaintainedEvidence">[],
  asOf?: string,
) {
  return visibleUnmaintained([...evidence, ...rules.flatMap((rule) => rule.unmaintainedEvidence ?? [])], asOf);
}
