import { isIsoDate, type LifecycleEvent, type RegistryV2Rule } from "../../src/registry.js";
import { releaseLineFromVers } from "../../src/rule-versions.js";
import { rulesFor } from "../../src/rules-for.js";
import { getCompiledVers, versContains } from "../../src/vers/index.js";
import type { Cycle, Field } from "./fetch.js";

export interface Mapping {
  purl: string;
  policy: string | null;
  fields: Partial<Record<Field, LifecycleEvent[]>>;
  reason: string;
  /** Exact package builds used to compare a distribution release's policy. */
  packageVersions?: Record<string, string>;
}

export interface DatedRule {
  date: string;
  ruleId: string;
  sources: RegistryV2Rule["sources"];
}

function candidateVersions(cycle: Cycle, preferred: string | undefined, scheme: string): string[] {
  const candidates = [preferred, cycle.latest, cycle.name].filter(
    (value): value is string => value !== null && value !== undefined,
  );
  const numeric = /^\d+(?:\.\d+){0,2}$/u.test(cycle.name);
  if (!numeric) return candidates;
  const padded = [...cycle.name.split("."), "0", "0"].slice(0, 3).join(".");
  const normalize = (version: string) => {
    if (scheme === "golang") return version.startsWith("v") ? version : `v${version}`;
    return version.replace(/^v(?=\d)/u, "");
  };
  return [...new Set([...candidates.map(normalize), normalize(padded)])];
}

function ruleDate(rule: RegistryV2Rule, cycle: Cycle, preferred?: string): string | undefined {
  const range = getCompiledVers(rule);
  const versions = candidateVersions(cycle, preferred, range.scheme);
  const line = releaseLineFromVers(rule.vers)?.id.replace(/\.x$/u, "");
  // An aggregate deadline says nothing about an individual line without a line-specific date.
  const lineDeadlines = rule["x-release-line-deadlines"];
  const date = lineDeadlines ? lineDeadlines[cycle.name] : line === cycle.name ? rule.deadline : undefined;
  if (!isIsoDate(date)) return undefined;
  for (const version of versions) {
    const label = version.replace(/^v/u, "");
    if (label !== cycle.name && !label.startsWith(`${cycle.name}.`)) continue;
    try {
      if (!versContains(range, version)) continue;
    } catch (error) {
      // A release may use a version spelling that this rule's scheme cannot represent.
      if ((error as Error).name !== "VersError") throw error;
      continue;
    }
    for (const [key, value] of Object.entries(rule)) {
      if (!key.startsWith("x-") || typeof value !== "object" || value === null) continue;
      const month = (value as Record<string, unknown>).endOfLifeMonth;
      if (typeof month === "string" && /^\d{4}-\d{2}$/u.test(month) && date.startsWith(month)) return month;
    }
    return date;
  }
  return undefined;
}

export function ebbCycles(mapping: Mapping, lookup = rulesFor): string[] {
  const events = new Set(Object.values(mapping.fields).flat());
  if (!events.size) return [];
  return [
    ...new Set(
      lookup(mapping.purl).flatMap((rule) => {
        if (!events.has(rule.event)) return [];
        if (rule["x-release-line-deadlines"]) return Object.keys(rule["x-release-line-deadlines"]);
        const line = releaseLineFromVers(rule.vers)?.id.replace(/\.x$/u, "");
        return rule.deadline && line && line !== "*" ? [line] : [];
      }),
    ),
  ];
}

export function ebbDates(
  mapping: Mapping,
  cycle: Cycle,
  field: Field,
  preferred?: string,
  lookup: (purl: string) => RegistryV2Rule[] = rulesFor,
): DatedRule[] {
  const events = mapping.fields[field];
  if (!events) return [];
  return lookup(mapping.purl)
    .flatMap((rule) => {
      if (!events.includes(rule.event)) return [];
      const version = mapping.packageVersions?.[cycle.name];
      const date = mapping.packageVersions
        ? version && versContains(getCompiledVers(rule), version) && rule.deadline
        : ruleDate(rule, cycle, preferred);
      return date ? [{ date, ruleId: rule.id, sources: rule.sources }] : [];
    })
    .sort((a, b) => a.ruleId.localeCompare(b.ruleId, "en"));
}
