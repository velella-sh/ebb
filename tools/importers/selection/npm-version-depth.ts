import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { NPM_NAME, packageMetadataUrl, purlFor } from "../npm.js";

export const NPM_VERSION_DEPTH_SELECTION_PATH = "tools/importers/selection/npm-version-depth.json";
export const NPM_VERSION_DEPTH_SELECTION_SCHEMA = "ebb.npm-version-depth.selection.v1";

export interface NpmVersionDepthInput {
  readonly url: string;
  readonly accessedAt: string;
  readonly sha256: string;
  readonly upstreamSha256: string;
  readonly pointer: string;
}

export interface NpmVersionDepthPackage {
  readonly name: string;
  readonly purl: string;
}

export interface NpmVersionDepthSelection {
  readonly schemaVersion: typeof NPM_VERSION_DEPTH_SELECTION_SCHEMA;
  readonly selectionQuery: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly capturedAt: string;
  readonly packages: readonly NpmVersionDepthPackage[];
  readonly inputs: readonly NpmVersionDepthInput[];
  readonly skippedScopes: readonly { readonly scope: string; readonly reason: string }[];
  readonly digest: string;
}

const SHA256 = /^[a-f0-9]{64}$/u;

function core(selection: Omit<NpmVersionDepthSelection, "digest">) {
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

export function npmVersionDepthSelectionDigest(selection: Omit<NpmVersionDepthSelection, "digest">) {
  return createHash("sha256")
    .update(JSON.stringify(core(selection)))
    .digest("hex");
}

export function validateNpmVersionDepthSelection(
  value: unknown,
  path = NPM_VERSION_DEPTH_SELECTION_PATH,
): NpmVersionDepthSelection {
  const fail = (message: string): never => {
    throw new Error(`Invalid npm version depth selection: ${path}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<NpmVersionDepthSelection>;
  if (input.schemaVersion !== NPM_VERSION_DEPTH_SELECTION_SCHEMA)
    return fail(`schemaVersion must be "${NPM_VERSION_DEPTH_SELECTION_SCHEMA}"`);
  if (typeof input.selectionQuery !== "string" || !input.selectionQuery.trim())
    return fail("selectionQuery is required");
  const cursor = input.cursor;
  if (
    !cursor ||
    typeof cursor !== "object" ||
    !Number.isSafeInteger(cursor.offset) ||
    cursor.offset < 0 ||
    !Number.isSafeInteger(cursor.limit) ||
    cursor.limit < 1 ||
    (cursor.next !== null && (!Number.isSafeInteger(cursor.next) || cursor.next <= cursor.offset))
  )
    return fail("cursor needs non-negative offset, positive limit and next offset or null");
  if (typeof input.capturedAt !== "string" || !isIsoDate(input.capturedAt))
    return fail("capturedAt must be YYYY-MM-DD");
  if (!Array.isArray(input.packages) || input.packages.length === 0) return fail("packages must be non-empty");
  const names = new Set<string>();
  for (const [index, entry] of input.packages.entries()) {
    if (!entry || typeof entry !== "object") return fail(`packages[${index}] is not an object`);
    if (typeof entry.name !== "string" || !NPM_NAME.test(entry.name))
      return fail(`packages[${index}].name must be a valid npm package name`);
    if (names.has(entry.name)) return fail(`packages[${index}] repeats ${entry.name}`);
    names.add(entry.name);
    if (entry.purl !== purlFor(entry.name)) return fail(`packages[${index}].purl must be ${purlFor(entry.name)}`);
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
    if (typeof entry.upstreamSha256 !== "string" || !SHA256.test(entry.upstreamSha256))
      return fail(`inputs[${index}].upstreamSha256 must be a SHA-256 hex string`);
    if (typeof entry.pointer !== "string" || !/^\/\S*$/u.test(entry.pointer))
      return fail(`inputs[${index}].pointer must be a JSON pointer`);
  }
  for (const entry of input.packages)
    if (!urls.has(packageMetadataUrl(entry.name))) return fail(`inputs must include ${packageMetadataUrl(entry.name)}`);
  if (!Array.isArray(input.skippedScopes)) return fail("skippedScopes must be a list");
  for (const [index, skipped] of input.skippedScopes.entries()) {
    if (!skipped || typeof skipped !== "object" || typeof skipped.scope !== "string" || !skipped.scope.trim())
      return fail(`skippedScopes[${index}].scope is required`);
    if (typeof skipped.reason !== "string" || !skipped.reason.trim())
      return fail(`skippedScopes[${index}].reason is required`);
  }
  if (typeof input.digest !== "string" || !SHA256.test(input.digest))
    return fail("digest must be a SHA-256 hex string");
  const digest = npmVersionDepthSelectionDigest(input as Omit<NpmVersionDepthSelection, "digest">);
  if (digest !== input.digest) return fail("digest does not match the frozen selection");
  return input as NpmVersionDepthSelection;
}

export function serializeNpmVersionDepthSelection(selection: NpmVersionDepthSelection): string {
  const coreValue = core(selection);
  const serialized: NpmVersionDepthSelection = {
    ...coreValue,
    digest: npmVersionDepthSelectionDigest(coreValue),
  };
  return `${JSON.stringify(serialized, null, 2)}\n`;
}

export async function readNpmVersionDepthSelection(
  path = NPM_VERSION_DEPTH_SELECTION_PATH,
): Promise<NpmVersionDepthSelection> {
  return validateNpmVersionDepthSelection(JSON.parse(await readFile(path, "utf8")) as unknown, path);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2] ?? NPM_VERSION_DEPTH_SELECTION_PATH;
  const selection = await readNpmVersionDepthSelection(path);
  await writeFile(path, serializeNpmVersionDepthSelection(selection));
  console.log(`Normalized npm version depth selection: ${path}`);
}
