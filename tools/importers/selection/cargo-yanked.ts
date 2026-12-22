import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { cargoIndexUrl } from "../rust-2.js";

export const CARGO_YANKED_SELECTION_PATH = "tools/importers/selection/cargo-yanked.json";
export const CARGO_YANKED_SELECTION_SCHEMA = "ebb.cargo-yanked.selection.v1";

/** Cargo accepts ASCII letters, digits, `-` and `_`; the index path is the lowercase name. */
export const CARGO_NAME = /^[a-zA-Z][a-zA-Z0-9_-]*$/u;

export interface CargoYankedInput {
  readonly url: string;
  readonly accessedAt: string;
  readonly sha256: string;
  readonly pointer: string;
}

export interface CargoYankedCrate {
  readonly name: string;
  readonly purl: string;
}

export interface CargoYankedSelection {
  readonly schemaVersion: typeof CARGO_YANKED_SELECTION_SCHEMA;
  readonly selectionQuery: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly capturedAt: string;
  readonly crates: readonly CargoYankedCrate[];
  readonly inputs: readonly CargoYankedInput[];
  readonly skippedScopes: readonly { readonly scope: string; readonly reason: string }[];
  readonly digest: string;
}

const SHA256 = /^[a-f0-9]{64}$/u;

function core(selection: Omit<CargoYankedSelection, "digest">) {
  return {
    schemaVersion: selection.schemaVersion,
    selectionQuery: selection.selectionQuery,
    cursor: selection.cursor,
    capturedAt: selection.capturedAt,
    crates: selection.crates,
    inputs: selection.inputs,
    skippedScopes: selection.skippedScopes,
  };
}

export function cargoYankedSelectionDigest(selection: Omit<CargoYankedSelection, "digest">) {
  return createHash("sha256")
    .update(JSON.stringify(core(selection)))
    .digest("hex");
}

export function validateCargoYankedSelection(value: unknown, path = CARGO_YANKED_SELECTION_PATH): CargoYankedSelection {
  const fail = (message: string): never => {
    throw new Error(`Invalid Cargo yanked selection: ${path}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<CargoYankedSelection>;
  if (input.schemaVersion !== CARGO_YANKED_SELECTION_SCHEMA)
    return fail(`schemaVersion must be "${CARGO_YANKED_SELECTION_SCHEMA}"`);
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
  if (!Array.isArray(input.crates) || input.crates.length === 0) return fail("crates must be non-empty");
  const names = new Set<string>();
  for (const [index, entry] of input.crates.entries()) {
    if (!entry || typeof entry !== "object") return fail(`crates[${index}] is not an object`);
    if (typeof entry.name !== "string" || !CARGO_NAME.test(entry.name))
      return fail(`crates[${index}].name must be a valid crate name`);
    const normalized = entry.name.toLowerCase();
    if (names.has(normalized)) return fail(`crates[${index}] repeats ${entry.name}`);
    names.add(normalized);
    if (entry.purl !== `pkg:cargo/${entry.name}`) return fail(`crates[${index}].purl must be pkg:cargo/${entry.name}`);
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
  for (const entry of input.crates)
    if (!urls.has(cargoIndexUrl(entry.name))) return fail(`inputs must include ${cargoIndexUrl(entry.name)}`);
  if (!Array.isArray(input.skippedScopes)) return fail("skippedScopes must be a list");
  for (const [index, skipped] of input.skippedScopes.entries()) {
    if (!skipped || typeof skipped !== "object" || typeof skipped.scope !== "string" || !skipped.scope.trim())
      return fail(`skippedScopes[${index}].scope is required`);
    if (typeof skipped.reason !== "string" || !skipped.reason.trim())
      return fail(`skippedScopes[${index}].reason is required`);
  }
  if (typeof input.digest !== "string" || !SHA256.test(input.digest))
    return fail("digest must be a SHA-256 hex string");
  const digest = cargoYankedSelectionDigest(input as Omit<CargoYankedSelection, "digest">);
  if (digest !== input.digest) return fail("digest does not match the frozen selection");
  return input as CargoYankedSelection;
}

export function serializeCargoYankedSelection(selection: CargoYankedSelection): string {
  const coreValue = core(selection);
  const serialized: CargoYankedSelection = {
    ...coreValue,
    digest: cargoYankedSelectionDigest(coreValue),
  };
  return `${JSON.stringify(serialized, null, 2)}\n`;
}

export async function readCargoYankedSelection(path = CARGO_YANKED_SELECTION_PATH): Promise<CargoYankedSelection> {
  return validateCargoYankedSelection(JSON.parse(await readFile(path, "utf8")) as unknown, path);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2] ?? CARGO_YANKED_SELECTION_PATH;
  const selection = await readCargoYankedSelection(path);
  await writeFile(path, serializeCargoYankedSelection(selection));
  console.log(`Normalized Cargo yanked selection: ${path}`);
}
