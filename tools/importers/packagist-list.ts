import { fetchJson, ImporterError, type ImporterContext } from "./types.js";

export const PACKAGIST_LIST_URL = "https://packagist.org/packages/list.json?fields[]=abandoned";
export type AbandonedFlag = true | string;

const isLowerAlphaNumeric = (code: number): boolean => (code >= 0x30 && code <= 0x39) || (code >= 0x61 && code <= 0x7a);

/**
 * One side of a package name: lowercase alphanumeric runs joined by a single `.`, `_`, or `-`, and, in
 * the package part, also by a doubled `--`. Leading, trailing, and doubled separators do not count.
 */
function isComposerSegment(segment: string, allowDoubleHyphen: boolean): boolean {
  let index = 0;
  // Nothing but a separator has been seen yet, so the segment must start with an alphanumeric.
  let afterSeparator = true;
  while (index < segment.length) {
    const code = segment.charCodeAt(index);
    if (isLowerAlphaNumeric(code)) {
      afterSeparator = false;
      index += 1;
      continue;
    }
    if (afterSeparator) return false;
    if (code === 0x2d && allowDoubleHyphen && segment.charCodeAt(index + 1) === 0x2d) index += 2;
    else if (code === 0x2d || code === 0x2e || code === 0x5f) index += 1;
    else return false;
    afterSeparator = true;
  }
  return !afterSeparator;
}

/**
 * Whether `value` is a Composer package name: `vendor/name`, lowercase, as Packagist stores it.
 * https://getcomposer.org/doc/04-schema.md#name
 *
 * A manual scan keeps this linear. The equivalent expression
 * `^[a-z0-9](?:[_.-]?[a-z0-9]+)*\/[a-z0-9](?:(?:[_.]|-{1,2})?[a-z0-9]+)*$` backtracks exponentially
 * on input such as `"a".repeat(31) + "!"`, and Packagist metadata supplies both the name and the
 * abandonment replacement that are checked here (`js/redos`).
 */
export function isComposerPackageName(value: string): boolean {
  const slash = value.indexOf("/");
  if (slash <= 0 || slash !== value.lastIndexOf("/")) return false;
  return isComposerSegment(value.slice(0, slash), false) && isComposerSegment(value.slice(slash + 1), true);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readPackagistIndex(
  context: ImporterContext,
): Promise<ReadonlyMap<string, AbandonedFlag | undefined>> {
  const response = await fetchJson<unknown>(context, PACKAGIST_LIST_URL, {
    accept: "application/json",
    redirect: "error",
  });
  // The documented singular key and the live plural key have both appeared in Packagist examples.
  const packages = isObject(response) ? (response.packages ?? response.package) : undefined;
  if (!isObject(packages) || Object.keys(packages).length === 0) {
    throw new ImporterError("Packagist package list has no package index.");
  }
  const index = new Map<string, AbandonedFlag | undefined>();
  for (const [name, entry] of Object.entries(packages)) {
    if (!isComposerPackageName(name)) continue;
    if (!isObject(entry)) throw new ImporterError(`Invalid Packagist index entry: ${name}`);
    const flag = entry.abandoned;
    if (flag === true) index.set(name, true);
    else if (typeof flag === "string" && flag.trim()) index.set(name, flag.trim());
    else if (flag === undefined || flag === false) index.set(name, undefined);
    else throw new ImporterError(`Invalid Packagist abandoned flag: ${name}`);
  }
  return index;
}

export function replacementKind(value: string, names: ReadonlyMap<string, unknown>): "package" | "url" | "text" {
  if (isComposerPackageName(value) && names.has(value)) return "package";
  if (URL.canParse(value) && ["https:", "http:"].includes(new URL(value).protocol)) return "url";
  return "text";
}
