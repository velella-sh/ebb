import { readFile } from "node:fs/promises";
import type { CompatibilityRow } from "../../../src/compat.js";

export const KUBERNETES_COMPATIBILITY_SELECTION = "tools/importers/selection/kubernetes-compatibility.json";

export interface KubernetesCompatibilitySelection {
  schemaVersion: "ebb.kubernetes-compatibility-selection.v1";
  selectedAt: string;
  selectionQuery: {
    subjects: string[];
    versions: string[];
    evidence: string[];
  };
  cursor: Record<string, unknown>;
  inputs: { url: string; sha256: string; pointer: string }[];
  skippedScopes: { scope: string; reason: string }[];
  baseline: { eligibleKeys: string[]; coverageDenominator: number; digest: string };
}

export function rowKey(row: CompatibilityRow): string {
  return [
    row.kind,
    row.subject,
    row.subjectVers,
    row.requires
      .map(({ purl, vers }) => `${purl}=${vers}`)
      .sort()
      .join("&"),
  ].join("|");
}

export function eligibleKeys(rows: readonly CompatibilityRow[]): string[] {
  return [...new Set(rows.map(rowKey))].sort();
}

export function validateKubernetesCompatibilitySelection(value: unknown): KubernetesCompatibilitySelection {
  const selection = value as Partial<KubernetesCompatibilitySelection>;
  if (selection.schemaVersion !== "ebb.kubernetes-compatibility-selection.v1")
    throw new Error("Invalid kubernetes-compatibility selection schemaVersion.");
  if (!selection.selectionQuery || !selection.cursor || !selection.baseline)
    throw new Error("Incomplete kubernetes-compatibility selection.");
  if (
    !Array.isArray(selection.inputs) ||
    !selection.inputs.every((input) => input.url && /^[a-f0-9]{64}$/u.test(input.sha256))
  )
    throw new Error("Invalid kubernetes-compatibility input pin.");
  if (!Array.isArray(selection.skippedScopes)) throw new Error("Missing skipped scopes.");
  if (
    !Array.isArray(selection.baseline.eligibleKeys) ||
    selection.baseline.coverageDenominator !== selection.baseline.eligibleKeys.length ||
    !/^[a-f0-9]{64}$/u.test(selection.baseline.digest)
  )
    throw new Error("Invalid kubernetes-compatibility baseline.");
  return selection as KubernetesCompatibilitySelection;
}

export async function readKubernetesCompatibilitySelection(
  path = KUBERNETES_COMPATIBILITY_SELECTION,
): Promise<KubernetesCompatibilitySelection> {
  return validateKubernetesCompatibilitySelection(JSON.parse(await readFile(path, "utf8")) as unknown);
}
