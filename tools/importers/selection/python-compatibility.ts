import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { PYPI_NAME, normalizeProject } from "../pypi.js";

export const PYTHON_COMPATIBILITY_SELECTION_PATH = "tools/importers/selection/python-compatibility.json";
export const PYTHON_COMPATIBILITY_SELECTION_SCHEMA = "ebb.python-compatibility.selection.v1";
export const PYTHON_COMPATIBILITY_RUNTIME = "pkg:generic/python";

export interface PythonCompatibilitySource {
  readonly url: string;
  readonly title: string;
  readonly pointer: string;
}

export interface PythonCompatibilityKey {
  readonly name: string;
  readonly purl: string;
  readonly latestStable: string;
  readonly sources: readonly PythonCompatibilitySource[];
}

export interface PythonCompatibilitySelection {
  readonly schemaVersion: typeof PYTHON_COMPATIBILITY_SELECTION_SCHEMA;
  readonly selectionQuery: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly capturedAt: string;
  readonly runtime: typeof PYTHON_COMPATIBILITY_RUNTIME;
  readonly runtimeLines: readonly string[];
  readonly keys: readonly PythonCompatibilityKey[];
  readonly skippedScopes: readonly { readonly scope: string; readonly reason: string }[];
  readonly digest: string;
}

const PYTHON_LINE = /^\d+\.\d+$/u;
const PYTHON_PRERELEASE = /^\d+\.\d+(?:\.\d+)?(?:a|b|rc)\d+$/u;
const STABLE_VERSION = /^\d+(?:\.\d+){1,2}$/u;
const SOURCE_URL = /^https:\/\/[^\s]+$/u;
const POINTER = /^#[A-Za-z0-9._-]+$/u;

function core(selection: Omit<PythonCompatibilitySelection, "digest">) {
  return {
    schemaVersion: selection.schemaVersion,
    selectionQuery: selection.selectionQuery,
    cursor: selection.cursor,
    capturedAt: selection.capturedAt,
    runtime: selection.runtime,
    runtimeLines: selection.runtimeLines,
    keys: selection.keys,
    skippedScopes: selection.skippedScopes,
  };
}

export function pythonCompatibilitySelectionDigest(selection: Omit<PythonCompatibilitySelection, "digest">) {
  return createHash("sha256")
    .update(JSON.stringify(core(selection)))
    .digest("hex");
}

export function validatePythonCompatibilitySelection(
  value: unknown,
  path = PYTHON_COMPATIBILITY_SELECTION_PATH,
): PythonCompatibilitySelection {
  const fail = (message: string): never => {
    throw new Error(`Invalid Python compatibility selection: ${path}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<PythonCompatibilitySelection>;
  if (input.schemaVersion !== PYTHON_COMPATIBILITY_SELECTION_SCHEMA)
    return fail(`schemaVersion must be "${PYTHON_COMPATIBILITY_SELECTION_SCHEMA}"`);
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
  if (input.runtime !== PYTHON_COMPATIBILITY_RUNTIME) return fail(`runtime must be ${PYTHON_COMPATIBILITY_RUNTIME}`);
  if (
    !Array.isArray(input.runtimeLines) ||
    input.runtimeLines.length === 0 ||
    input.runtimeLines.some((line) => typeof line !== "string" || !PYTHON_LINE.test(line)) ||
    new Set(input.runtimeLines).size !== input.runtimeLines.length
  )
    return fail("runtimeLines must be unique Python major.minor versions");
  if (!Array.isArray(input.keys) || input.keys.length === 0) return fail("keys must be non-empty");
  const names = new Set<string>();
  for (const [index, key] of input.keys.entries()) {
    if (!key || typeof key !== "object") return fail(`keys[${index}] is not an object`);
    if (typeof key.name !== "string" || !PYPI_NAME.test(key.name) || normalizeProject(key.name) !== key.name)
      return fail(`keys[${index}].name must be a normalized PyPI project name`);
    if (names.has(key.name)) return fail(`keys[${index}] repeats ${key.name}`);
    names.add(key.name);
    if (key.purl !== `pkg:pypi/${key.name}`) return fail(`keys[${index}].purl must be pkg:pypi/${key.name}`);
    if (
      typeof key.latestStable !== "string" ||
      !STABLE_VERSION.test(key.latestStable) ||
      PYTHON_PRERELEASE.test(key.latestStable)
    )
      return fail(`keys[${index}].latestStable must be a stable release version`);
    if (!Array.isArray(key.sources) || key.sources.length === 0)
      return fail(`keys[${index}].sources must be non-empty`);
    for (const [sourceIndex, source] of key.sources.entries()) {
      if (!source || typeof source !== "object") return fail(`keys[${index}].sources[${sourceIndex}] is not an object`);
      if (typeof source.url !== "string" || !SOURCE_URL.test(source.url))
        return fail(`keys[${index}].sources[${sourceIndex}].url must be https`);
      if (typeof source.title !== "string" || !source.title.trim())
        return fail(`keys[${index}].sources[${sourceIndex}].title is required`);
      if (typeof source.pointer !== "string" || !POINTER.test(source.pointer))
        return fail(`keys[${index}].sources[${sourceIndex}].pointer must be a fragment pointer`);
    }
  }
  if (!Array.isArray(input.skippedScopes)) return fail("skippedScopes must be a list");
  for (const [index, skipped] of input.skippedScopes.entries()) {
    if (!skipped || typeof skipped !== "object" || typeof skipped.scope !== "string" || !skipped.scope.trim())
      return fail(`skippedScopes[${index}].scope is required`);
    if (typeof skipped.reason !== "string" || !skipped.reason.trim())
      return fail(`skippedScopes[${index}].reason is required`);
  }
  if (typeof input.digest !== "string" || !/^[a-f0-9]{64}$/u.test(input.digest))
    return fail("digest must be a SHA-256 hex string");
  const digest = pythonCompatibilitySelectionDigest(input as Omit<PythonCompatibilitySelection, "digest">);
  if (digest !== input.digest) return fail("digest does not match the frozen selection");
  return input as PythonCompatibilitySelection;
}

export function serializePythonCompatibilitySelection(selection: PythonCompatibilitySelection): string {
  const coreValue = core(selection);
  const serialized: PythonCompatibilitySelection = {
    ...coreValue,
    digest: pythonCompatibilitySelectionDigest(coreValue),
  };
  return `${JSON.stringify(serialized, null, 2)}\n`;
}

export async function readPythonCompatibilitySelection(
  path = PYTHON_COMPATIBILITY_SELECTION_PATH,
): Promise<PythonCompatibilitySelection> {
  return validatePythonCompatibilitySelection(JSON.parse(await readFile(path, "utf8")) as unknown, path);
}

export function pythonCompatibilityEligibleKeys(selection: PythonCompatibilitySelection): string[] {
  const keys: string[] = [];
  for (const key of selection.keys) {
    for (const line of selection.runtimeLines)
      keys.push(`${key.purl}@${key.latestStable}|${selection.runtime}@${line}`);
  }
  return keys;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2] ?? PYTHON_COMPATIBILITY_SELECTION_PATH;
  const selection = await readPythonCompatibilitySelection(path);
  await writeFile(path, serializePythonCompatibilitySelection(selection));
  console.log(`Normalized Python compatibility selection: ${path}`);
}
