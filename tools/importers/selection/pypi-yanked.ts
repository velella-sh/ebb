import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { normalizeProject, PYPI_NAME, simpleUrl } from "../pypi.js";

export const PYPI_YANKED_SELECTION_PATH = "tools/importers/selection/pypi-yanked.json";
export const PYPI_YANKED_SELECTION_SCHEMA = "ebb.pypi-yanked.selection.v1";

export interface PypiYankedInput {
  readonly url: string;
  readonly accessedAt: string;
  readonly sha256: string;
  readonly pointer: string;
}

export interface PypiYankedPackage {
  readonly name: string;
  readonly purl: string;
}

export interface PypiYankedSelection {
  readonly schemaVersion: typeof PYPI_YANKED_SELECTION_SCHEMA;
  readonly selectionQuery: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly capturedAt: string;
  readonly packages: readonly PypiYankedPackage[];
  readonly inputs: readonly PypiYankedInput[];
  readonly skippedScopes: readonly { readonly scope: string; readonly reason: string }[];
  readonly digest: string;
}

const SHA256 = /^[a-f0-9]{64}$/u;

function core(selection: Omit<PypiYankedSelection, "digest">) {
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

export function pypiYankedSelectionDigest(selection: Omit<PypiYankedSelection, "digest">) {
  return createHash("sha256")
    .update(JSON.stringify(core(selection)))
    .digest("hex");
}

export function validatePypiYankedSelection(value: unknown, path = PYPI_YANKED_SELECTION_PATH): PypiYankedSelection {
  const fail = (message: string): never => {
    throw new Error(`Invalid PyPI yanked selection: ${path}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<PypiYankedSelection>;
  if (input.schemaVersion !== PYPI_YANKED_SELECTION_SCHEMA)
    return fail(`schemaVersion must be "${PYPI_YANKED_SELECTION_SCHEMA}"`);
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
    if (typeof entry.name !== "string" || !PYPI_NAME.test(entry.name))
      return fail(`packages[${index}].name must be a valid PyPI project name`);
    const normalized = normalizeProject(entry.name);
    if (names.has(normalized)) return fail(`packages[${index}] repeats ${entry.name}`);
    names.add(normalized);
    if (entry.purl !== `pkg:pypi/${normalized}`) return fail(`packages[${index}].purl must be pkg:pypi/${normalized}`);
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
    if (!urls.has(simpleUrl(entry.name))) return fail(`inputs must include ${simpleUrl(entry.name)}`);
  if (!Array.isArray(input.skippedScopes)) return fail("skippedScopes must be a list");
  for (const [index, skipped] of input.skippedScopes.entries()) {
    if (!skipped || typeof skipped !== "object" || typeof skipped.scope !== "string" || !skipped.scope.trim())
      return fail(`skippedScopes[${index}].scope is required`);
    if (typeof skipped.reason !== "string" || !skipped.reason.trim())
      return fail(`skippedScopes[${index}].reason is required`);
  }
  if (typeof input.digest !== "string" || !SHA256.test(input.digest))
    return fail("digest must be a SHA-256 hex string");
  const digest = pypiYankedSelectionDigest(input as Omit<PypiYankedSelection, "digest">);
  if (digest !== input.digest) return fail("digest does not match the frozen selection");
  return input as PypiYankedSelection;
}

export function serializePypiYankedSelection(selection: PypiYankedSelection): string {
  const coreValue = core(selection);
  const serialized: PypiYankedSelection = {
    ...coreValue,
    digest: pypiYankedSelectionDigest(coreValue),
  };
  return `${JSON.stringify(serialized, null, 2)}\n`;
}

export async function readPypiYankedSelection(path = PYPI_YANKED_SELECTION_PATH): Promise<PypiYankedSelection> {
  return validatePypiYankedSelection(JSON.parse(await readFile(path, "utf8")) as unknown, path);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2] ?? PYPI_YANKED_SELECTION_PATH;
  const selection = await readPypiYankedSelection(path);
  await writeFile(path, serializePypiYankedSelection(selection));
  console.log(`Normalized PyPI yanked selection: ${path}`);
}
