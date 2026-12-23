import { readFile } from "node:fs/promises";
import { baselineDigest } from "./database-driver-compatibility.js";

export const GPU_COMPATIBILITY_SELECTION = "tools/importers/selection/gpu-compatibility.json";

export interface GpuCompatibilitySelection {
  schemaVersion: "ebb.gpu-compatibility-selection.v1";
  selectedAt: string;
  selectionQuery: { subjects: string[]; oses: string[]; evidence: string[] };
  cursor: Record<string, unknown>;
  inputs: { url: string; sourceUrl: string; accessedAt: string; sha256: string; pointer: string }[];
  skippedScopes: { scope: string; reason: string }[];
  baseline: { eligibleKeys: string[]; coveredKeys: string[]; coverageDenominator: number; digest: string };
}

export function validateGpuCompatibilitySelection(value: unknown): GpuCompatibilitySelection {
  const selection = value as Partial<GpuCompatibilitySelection>;
  if (selection.schemaVersion !== "ebb.gpu-compatibility-selection.v1")
    throw new Error("Invalid gpu-compatibility selection schemaVersion.");
  if (!selection.selectionQuery || !selection.cursor || !selection.baseline || !Array.isArray(selection.skippedScopes))
    throw new Error("Incomplete gpu-compatibility selection.");
  if (!selection.inputs?.every((input) => input.url && input.pointer && /^[a-f0-9]{64}$/u.test(input.sha256)))
    throw new Error("Invalid gpu-compatibility input pin.");
  const { eligibleKeys, coverageDenominator, digest } = selection.baseline;
  if (
    !Array.isArray(eligibleKeys) ||
    coverageDenominator !== eligibleKeys.length ||
    digest !== baselineDigest(eligibleKeys)
  )
    throw new Error("Invalid gpu-compatibility baseline.");
  return selection as GpuCompatibilitySelection;
}

export async function readGpuCompatibilitySelection(
  path = GPU_COMPATIBILITY_SELECTION,
): Promise<GpuCompatibilitySelection> {
  return validateGpuCompatibilitySelection(JSON.parse(await readFile(path, "utf8")) as unknown);
}
