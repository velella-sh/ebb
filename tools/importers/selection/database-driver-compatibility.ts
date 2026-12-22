import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { CompatibilityRow } from "../../../src/compat.js";

export const DATABASE_DRIVER_COMPATIBILITY_SELECTION = "tools/importers/selection/database-driver-compatibility.json";

export interface DatabaseDriverCompatibilitySelection {
  schemaVersion: "ebb.database-driver-compatibility-selection.v1";
  selectedAt: string;
  selectionQuery: {
    subjects: string[];
    versions: string[];
    evidence: string[];
  };
  cursor: Record<string, unknown>;
  inputs: { url: string; sourceUrl?: string; sha256: string; pointer: string; archivedAt?: string }[];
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

export function baselineDigest(keys: readonly string[]): string {
  return createHash("sha256")
    .update(`${keys.join("\n")}\n`)
    .digest("hex");
}

export function validateDatabaseDriverCompatibilitySelection(value: unknown): DatabaseDriverCompatibilitySelection {
  const selection = value as Partial<DatabaseDriverCompatibilitySelection>;
  if (selection.schemaVersion !== "ebb.database-driver-compatibility-selection.v1")
    throw new Error("Invalid database-driver-compatibility selection schemaVersion.");
  if (!selection.selectionQuery || !selection.cursor || !selection.baseline)
    throw new Error("Incomplete database-driver-compatibility selection.");
  if (
    !Array.isArray(selection.inputs) ||
    !selection.inputs.every(
      (input) => input.url && (!input.sourceUrl || input.sourceUrl.startsWith("https://")) && input.pointer,
    ) ||
    !selection.inputs.every((input) => /^[a-f0-9]{64}$/u.test(input.sha256))
  )
    throw new Error("Invalid database-driver-compatibility input pin.");
  if (!Array.isArray(selection.skippedScopes)) throw new Error("Missing skipped scopes.");
  if (
    !Array.isArray(selection.baseline.eligibleKeys) ||
    selection.baseline.coverageDenominator !== selection.baseline.eligibleKeys.length ||
    !/^[a-f0-9]{64}$/u.test(selection.baseline.digest) ||
    selection.baseline.digest !== baselineDigest(selection.baseline.eligibleKeys)
  )
    throw new Error("Invalid database-driver-compatibility baseline.");
  return selection as DatabaseDriverCompatibilitySelection;
}

export async function readDatabaseDriverCompatibilitySelection(
  path = DATABASE_DRIVER_COMPATIBILITY_SELECTION,
): Promise<DatabaseDriverCompatibilitySelection> {
  return validateDatabaseDriverCompatibilitySelection(JSON.parse(await readFile(path, "utf8")) as unknown);
}
