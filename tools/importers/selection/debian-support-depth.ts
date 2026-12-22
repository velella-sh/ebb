import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate } from "../../../src/registry.js";
import { debianMadisonUrl, debianSupportListUrl } from "../distro-packages.js";

export const DEBIAN_SUPPORT_DEPTH_SELECTION_PATH = "tools/importers/selection/debian-support-depth.json";
export const DEBIAN_SUPPORT_DEPTH_SELECTION_SCHEMA = "ebb.debian-support-depth.selection.v1";

export const DEBIAN_SUPPORT_SUITES = ["bullseye", "bookworm", "trixie"] as const;
export type DebianSupportSuite = (typeof DEBIAN_SUPPORT_SUITES)[number];

export interface DebianSupportDepthInput {
  readonly kind: "exception-list" | "source-builds";
  readonly suite: DebianSupportSuite;
  /** Source package name for source-builds inputs. */
  readonly source?: string;
  readonly url: string;
  readonly accessedAt: string;
  readonly sha256: string;
  readonly pointer: string;
}

export interface DebianSupportDepthSelection {
  readonly schemaVersion: typeof DEBIAN_SUPPORT_DEPTH_SELECTION_SCHEMA;
  readonly selectionQuery: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly capturedAt: string;
  readonly inputs: readonly DebianSupportDepthInput[];
  readonly skippedScopes: readonly { readonly scope: string; readonly reason: string }[];
  readonly digest: string;
}

const SHA256 = /^[a-f0-9]{64}$/u;
const SOURCE_NAME = /^[a-z0-9][a-z0-9+.-]*$/u;
const SUITES = new Set<string>(DEBIAN_SUPPORT_SUITES);

function core(selection: Omit<DebianSupportDepthSelection, "digest">) {
  return {
    schemaVersion: selection.schemaVersion,
    selectionQuery: selection.selectionQuery,
    cursor: selection.cursor,
    capturedAt: selection.capturedAt,
    inputs: selection.inputs,
    skippedScopes: selection.skippedScopes,
  };
}

export function debianSupportDepthSelectionDigest(selection: Omit<DebianSupportDepthSelection, "digest">) {
  return createHash("sha256")
    .update(JSON.stringify(core(selection)))
    .digest("hex");
}

export function validateDebianSupportDepthSelection(
  value: unknown,
  path = DEBIAN_SUPPORT_DEPTH_SELECTION_PATH,
): DebianSupportDepthSelection {
  const fail = (message: string): never => {
    throw new Error(`Invalid Debian support depth selection: ${path}: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<DebianSupportDepthSelection>;
  if (input.schemaVersion !== DEBIAN_SUPPORT_DEPTH_SELECTION_SCHEMA)
    return fail(`schemaVersion must be "${DEBIAN_SUPPORT_DEPTH_SELECTION_SCHEMA}"`);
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
  if (!Array.isArray(input.inputs) || input.inputs.length === 0) return fail("inputs must be non-empty");
  const urls = new Set<string>();
  const lists = new Map<string, number>();
  const targets = new Set<string>();
  for (const [index, entry] of input.inputs.entries()) {
    if (!entry || typeof entry !== "object") return fail(`inputs[${index}] is not an object`);
    if (entry.kind !== "exception-list" && entry.kind !== "source-builds")
      return fail(`inputs[${index}].kind must be exception-list or source-builds`);
    if (!SUITES.has(entry.suite)) return fail(`inputs[${index}].suite must be bullseye, bookworm or trixie`);
    if (entry.kind === "exception-list") {
      if (entry.source !== undefined) return fail(`inputs[${index}] exception-list must not name a source`);
      lists.set(entry.suite, (lists.get(entry.suite) ?? 0) + 1);
    } else {
      if (typeof entry.source !== "string" || !SOURCE_NAME.test(entry.source))
        return fail(`inputs[${index}].source must be a Debian source package name`);
      const key = `${entry.suite}:${entry.source}`;
      if (targets.has(key)) return fail(`inputs[${index}] repeats ${key}`);
      targets.add(key);
    }
    if (typeof entry.url !== "string" || !/^https:\/\/[^\s]+$/u.test(entry.url))
      return fail(`inputs[${index}].url must be https`);
    if (urls.has(entry.url)) return fail(`inputs[${index}] repeats ${entry.url}`);
    urls.add(entry.url);
    if (entry.kind === "exception-list" && entry.url !== debianSupportListUrl(entry.suite))
      return fail(`inputs[${index}].url must be the pinned Debian support list for ${entry.suite}`);
    if (entry.kind === "source-builds" && entry.url !== debianMadisonUrl(entry.source, entry.suite))
      return fail(`inputs[${index}].url must be Debian madison for ${entry.source} in ${entry.suite}`);
    if (typeof entry.accessedAt !== "string" || !isIsoDate(entry.accessedAt))
      return fail(`inputs[${index}].accessedAt must be YYYY-MM-DD`);
    if (typeof entry.sha256 !== "string" || !SHA256.test(entry.sha256))
      return fail(`inputs[${index}].sha256 must be a SHA-256 hex string`);
    if (typeof entry.pointer !== "string" || !/^\/\S*$/u.test(entry.pointer))
      return fail(`inputs[${index}].pointer must be a JSON pointer`);
  }
  for (const suite of DEBIAN_SUPPORT_SUITES)
    if (lists.get(suite) !== 1) return fail(`inputs must include exactly one exception list for ${suite}`);
  if (targets.size === 0) return fail("inputs must include source-builds targets");
  if (!Array.isArray(input.skippedScopes)) return fail("skippedScopes must be a list");
  for (const [index, skipped] of input.skippedScopes.entries()) {
    if (!skipped || typeof skipped !== "object" || typeof skipped.scope !== "string" || !skipped.scope.trim())
      return fail(`skippedScopes[${index}].scope is required`);
    if (typeof skipped.reason !== "string" || !skipped.reason.trim())
      return fail(`skippedScopes[${index}].reason is required`);
  }
  if (typeof input.digest !== "string" || !SHA256.test(input.digest))
    return fail("digest must be a SHA-256 hex string");
  const digest = debianSupportDepthSelectionDigest(input as Omit<DebianSupportDepthSelection, "digest">);
  if (digest !== input.digest) return fail("digest does not match the frozen selection");
  return input as DebianSupportDepthSelection;
}

export function serializeDebianSupportDepthSelection(selection: DebianSupportDepthSelection): string {
  const coreValue = core(selection);
  const serialized: DebianSupportDepthSelection = {
    ...coreValue,
    digest: debianSupportDepthSelectionDigest(coreValue),
  };
  return `${JSON.stringify(serialized, null, 2)}\n`;
}

export async function readDebianSupportDepthSelection(
  path = DEBIAN_SUPPORT_DEPTH_SELECTION_PATH,
): Promise<DebianSupportDepthSelection> {
  return validateDebianSupportDepthSelection(JSON.parse(await readFile(path, "utf8")) as unknown, path);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const path = process.argv[2] ?? DEBIAN_SUPPORT_DEPTH_SELECTION_PATH;
  const selection = await readDebianSupportDepthSelection(path);
  await writeFile(path, serializeDebianSupportDepthSelection(selection));
  console.log(`Normalized Debian support depth selection: ${path}`);
}
