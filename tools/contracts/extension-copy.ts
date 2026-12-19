import { isDeepStrictEqual } from "node:util";
import { parsePurl } from "../../src/purl.js";
import type { RegistryV2Rule } from "../../src/registry.js";

/** Replay historical evidence only for the exact removal of redundant copies. */
export function isExtensionCopy(before: RegistryV2Rule, after: RegistryV2Rule): boolean {
  const expected = structuredClone(before);
  const { namespace, name } = parsePurl(before.purl);
  const identity = namespace ? namespace + "/" + name : name;
  if (isDeepStrictEqual(before["x-release-line-deadlines"], before.releaseLineDeadlines))
    delete expected["x-release-line-deadlines"];
  const copies: Record<string, unknown> = {
    "x-npm.package": identity,
    "x-dart.package": identity,
    "x-github-actions.action": identity,
    "x-usage.scope": before.usageScope,
    "x-ical.sequence": before.calendarSequence,
    "x-ruby.estimated": before.estimated,
  };
  for (const key of Object.keys(expected)) {
    if (!key.startsWith("x-")) continue;
    const extension = key as `x-${string}`;
    const hints = expected[extension]!;
    const fields = Object.keys(hints);
    for (const field of fields) {
      const original = field === "endOfLifeMonth" ? before.endOfLifeMonth : copies[key + "." + field];
      if (original !== undefined && original === hints[field]) delete hints[field];
    }
    if (fields.length && !Object.keys(hints).length) delete expected[extension];
  }
  return !isDeepStrictEqual(expected, before) && isDeepStrictEqual(expected, after);
}
