import { isDeepStrictEqual } from "node:util";
import type { RegistryV2Rule } from "../../src/registry.js";
import { endOfLifeMonthFromRule } from "../../src/check-core.js";

/** Exact dual writes preserve the original evidence record, including historical failures. */
export function isExtensionCopy(before: RegistryV2Rule, after: RegistryV2Rule): boolean {
  const expected = { ...before };
  const copies = {
    releaseLineDeadlines: before["x-release-line-deadlines"],
    usageScope: before["x-usage"]?.scope,
    calendarSequence: before["x-ical"]?.sequence,
    endOfLifeMonth: endOfLifeMonthFromRule(before),
    estimated: before["x-ruby"]?.estimated,
  };
  for (const [key, value] of Object.entries(copies)) {
    if (value !== undefined && !Object.hasOwn(before, key)) Object.assign(expected, { [key]: value });
  }
  return !isDeepStrictEqual(expected, before) && isDeepStrictEqual(expected, after);
}
