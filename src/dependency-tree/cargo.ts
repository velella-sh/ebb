import type { CargoFeatureData } from "../dependency-graph.js";

/** @internal A dependency that a feature request activates, or the reason it stays out of the tree. */
export type CargoEdge = { name: string; range: string; features: string[]; reason?: string };

/** @internal The requested features that can change what a release depends on. */
export function cargoRequest(data: CargoFeatureData, requested: readonly string[]): string[] {
  return requested.filter(
    (feature) =>
      Object.hasOwn(data.features, feature) ||
      data.dependencies.some(([name, , alias, optional]) => optional && (alias || name) === feature),
  );
}

/** @internal Apply Cargo's feature rules to one release. */
export function cargoEdges(data: CargoFeatureData, requested: Iterable<string>): CargoEdge[] {
  const active = new Set<string>();
  const forwarded = new Map<string, string[]>();
  const visited = new Set<string>();
  const pending = [...requested];
  for (let feature = pending.pop(); feature !== undefined; feature = pending.pop()) {
    if (visited.has(feature)) continue;
    visited.add(feature);
    const slash = feature.indexOf("/");
    if (slash >= 0) {
      // `name/feature` also activates the dependency; `name?/feature` only forwards the feature.
      const weak = feature[slash - 1] === "?";
      const owner = feature.slice(0, weak ? slash - 1 : slash);
      if (!weak) {
        active.add(owner);
        if (Object.hasOwn(data.features, owner)) pending.push(owner);
      }
      forwarded.set(owner, [...(forwarded.get(owner) ?? []), feature.slice(slash + 1)]);
    } else if (feature.startsWith("dep:")) active.add(feature.slice(4));
    else if (Object.hasOwn(data.features, feature)) pending.push(...data.features[feature]!);
    else active.add(feature);
  }
  return data.dependencies.map(([name, range, alias, optional, target, defaults, features]) => {
    const reason = target ? "cargo-target" : optional && !active.has(alias || name) ? "cargo-optional" : undefined;
    return {
      name,
      range,
      features: [...features, ...(forwarded.get(alias || name) ?? []), ...(defaults ? ["default"] : [])],
      ...(reason && { reason }),
    };
  });
}
