import type { RegistryV2Rule } from "../registry.js";

const promoted: Record<string, string> = {
  "x-usage.scope": "usageScope",
  "x-ical.sequence": "calendarSequence",
  "x-ruby.estimated": "estimated",
};
const identities = new Set(["x-npm.package", "x-dart.package", "x-github-actions.action"]);

/** Project historical v2 input onto the current wire shape without changing signed data. */
export function ruleOutput(rule: RegistryV2Rule): RegistryV2Rule {
  let result = rule;
  if (rule["x-release-line-deadlines"]) {
    result = { ...rule };
    result.releaseLineDeadlines ??= rule["x-release-line-deadlines"] as Record<string, string>;
    delete result["x-release-line-deadlines"];
  }
  for (const key of Object.keys(result)) {
    if (!key.startsWith("x-")) continue;
    const extension = key as `x-${string}`;
    const hints = result[extension]!;
    for (const field of Object.keys(hints)) {
      const path = key + "." + field;
      const target = field === "endOfLifeMonth" ? field : promoted[path];
      if (!target && !identities.has(path)) continue;
      if (result === rule) result = { ...rule };
      if (target && !Object.hasOwn(result, target)) Object.assign(result, { [target]: hints[field] });
      if (result[extension] === hints) result[extension] = { ...hints };
      delete result[extension]![field];
    }
    if (result[extension] !== hints && !Object.keys(result[extension]!).length) delete result[extension];
  }
  return result;
}
