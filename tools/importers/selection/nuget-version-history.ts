import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { NUGET_PACKAGE_ID } from "../nuget-deprecation.js";

export const NUGET_VERSION_HISTORY_SELECTION_PATH = "tools/importers/selection/nuget-version-history.json";
export const NUGET_VERSION_HISTORY_SELECTION_SCHEMA = "ebb.nuget-version-history.selection.v1";

export interface NugetVersionHistoryInput {
  readonly url: string;
  readonly accessedAt: string;
  readonly sha256: string;
  readonly pointer: string;
}

export interface NugetVersionHistoryPackage {
  readonly id: string;
  readonly purl: string;
}

export interface NugetVersionHistorySelection {
  readonly schemaVersion: typeof NUGET_VERSION_HISTORY_SELECTION_SCHEMA;
  readonly selectionQuery: string;
  readonly cursor: { readonly at: string; readonly limit: number };
  readonly capturedAt: string;
  readonly packages: readonly NugetVersionHistoryPackage[];
  readonly inputs: readonly NugetVersionHistoryInput[];
  readonly skippedScopes: readonly { readonly scope: string; readonly reason: string }[];
  readonly digest: string;
}

const SHA256 = /^[a-f0-9]{64}$/u;
const CURSOR = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z$/u;

function core(selection: Omit<NugetVersionHistorySelection, "digest">) {
  return {
    schemaVersion: selection.schemaVersion,
    selectionQuery: selection.selectionQuery,
    cursor: selection.cursor,
    capturedAt: selection.capturedAt,
    packages: selection.packages,
    inputs: selection.inputs,
    skippedScopes: selection.skippedScopes,
  };
}

export function nugetVersionHistorySelectionDigest(selection: Omit<NugetVersionHistorySelection, "digest">) {
  return createHash("sha256")
    .update(JSON.stringify(core(selection)))
    .digest("hex");
}

export function validateNugetVersionHistorySelection(
  value: unknown,
  path = NUGET_VERSION_HISTORY_SELECTION_PATH,
): NugetVersionHistorySelection {
  const fail = (message: string): never => {
    throw new Error(`Invalid NuGet version history selection: ${path}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<NugetVersionHistorySelection>;
  if (input.schemaVersion !== NUGET_VERSION_HISTORY_SELECTION_SCHEMA)
    return fail(`schemaVersion must be "${NUGET_VERSION_HISTORY_SELECTION_SCHEMA}"`);
  if (typeof input.selectionQuery !== "string" || !input.selectionQuery.trim())
    return fail("selectionQuery is required");
  const cursor = input.cursor;
  if (
    !cursor ||
    typeof cursor !== "object" ||
    typeof cursor.at !== "string" ||
    !CURSOR.test(cursor.at) ||
    !Number.isFinite(Date.parse(cursor.at)) ||
    !Number.isSafeInteger(cursor.limit) ||
    cursor.limit < 1
  )
    return fail("cursor needs a NuGet catalog timestamp and a positive limit");
  if (typeof input.capturedAt !== "string" || !isIsoDate(input.capturedAt))
    return fail("capturedAt must be YYYY-MM-DD");
  if (!Array.isArray(input.packages) || input.packages.length === 0) return fail("packages must be non-empty");
  const names = new Set<string>();
  for (const [index, entry] of input.packages.entries()) {
    if (!entry || typeof entry !== "object") return fail(`packages[${index}] is not an object`);
    if (typeof entry.id !== "string" || !NUGET_PACKAGE_ID.test(entry.id))
      return fail(`packages[${index}].id must be a valid NuGet package ID`);
    if (names.has(entry.id.toLowerCase())) return fail(`packages[${index}] repeats ${entry.id}`);
    names.add(entry.id.toLowerCase());
    if (entry.purl !== `pkg:nuget/${entry.id}`) return fail(`packages[${index}].purl must be pkg:nuget/${entry.id}`);
  }
  if (!Array.isArray(input.inputs) || input.inputs.length === 0) return fail("inputs must be non-empty");
  const urls = new Set<string>();
  for (const [index, entry] of input.inputs.entries()) {
    if (!entry || typeof entry !== "object") return fail(`inputs[${index}] is not an object`);
    if (typeof entry.url !== "string" || !/^https:\/\/[^\s]+$/u.test(entry.url))
      return fail(`inputs[${index}].url must be https`);
    if (urls.has(entry.url)) return fail(`inputs[${index}] repeats ${entry.url}`);
    urls.add(entry.url);
    if (typeof entry.accessedAt !== "string" || !isIsoDate(entry.accessedAt))
      return fail(`inputs[${index}].accessedAt must be YYYY-MM-DD`);
    if (typeof entry.sha256 !== "string" || !SHA256.test(entry.sha256))
      return fail(`inputs[${index}].sha256 must be a SHA-256 hex string`);
    if (typeof entry.pointer !== "string" || !/^\/\S*$/u.test(entry.pointer))
      return fail(`inputs[${index}].pointer must be a JSON pointer`);
  }
  for (const entry of input.packages)
    if (![...urls].some((url) => url.includes(`/${entry.id.toLowerCase()}/`)))
      return fail(`inputs must include a registration for ${entry.id}`);
  if (!Array.isArray(input.skippedScopes)) return fail("skippedScopes must be a list");
  for (const [index, skipped] of input.skippedScopes.entries()) {
    if (!skipped || typeof skipped !== "object" || typeof skipped.scope !== "string" || !skipped.scope.trim())
      return fail(`skippedScopes[${index}].scope is required`);
    if (typeof skipped.reason !== "string" || !skipped.reason.trim())
      return fail(`skippedScopes[${index}].reason is required`);
  }
  if (typeof input.digest !== "string" || !SHA256.test(input.digest))
    return fail("digest must be a SHA-256 hex string");
  const digest = nugetVersionHistorySelectionDigest(input as Omit<NugetVersionHistorySelection, "digest">);
  if (digest !== input.digest) return fail("digest does not match the frozen selection");
  return input as NugetVersionHistorySelection;
}

export function serializeNugetVersionHistorySelection(selection: NugetVersionHistorySelection): string {
  const coreValue = core(selection);
  const serialized: NugetVersionHistorySelection = {
    ...coreValue,
    digest: nugetVersionHistorySelectionDigest(coreValue),
  };
  return `${JSON.stringify(serialized, null, 2)}\n`;
}

export async function readNugetVersionHistorySelection(
  path = NUGET_VERSION_HISTORY_SELECTION_PATH,
): Promise<NugetVersionHistorySelection> {
  return validateNugetVersionHistorySelection(JSON.parse(await readFile(path, "utf8")) as unknown, path);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2] ?? NUGET_VERSION_HISTORY_SELECTION_PATH;
  const selection = await readNugetVersionHistorySelection(path);
  await writeFile(path, serializeNugetVersionHistorySelection(selection));
  console.log(`Normalized NuGet version history selection: ${path}`);
}
