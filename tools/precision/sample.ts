import { createHash } from "node:crypto";
import type { RegistryV2Rule as Rule } from "../../src/registry.js";

// Worst-case binomial variance, 95% confidence, ten percentage points.
const target = Math.ceil((1.96 ** 2 * 0.25) / 0.1 ** 2);
export function sample<T extends Pick<Rule, "id" | "provenance">>(rules: T[], seed: string) {
  const groups = new Map<string, T[]>([["contrib", []]]);
  for (const rule of rules) {
    const owner = rule.provenance.importer ?? "manual";
    const group = groups.get(owner) ?? [];
    group.push(rule);
    groups.set(owner, group);
  }
  const rank = (r: T) =>
    createHash("sha256")
      .update(seed + "\n" + r.id)
      .digest("hex");
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([importer, group]) => ({
      importer,
      population: group.length,
      rules: group.sort((a, b) => rank(a).localeCompare(rank(b), "en")).slice(0, target),
    }));
}

export function interval(success: number, n: number) {
  const p = success / n,
    z = 1.96,
    d = 1 + (z * z) / n;
  const middle = p + (z * z) / (2 * n),
    radius = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (middle - radius) / d), Math.min(1, (middle + radius) / d)];
}
