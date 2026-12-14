import { createCanonicalAliases } from "../../src/purl-alias-data.js";
import { formatPurl, parsePurl, purlIdentity } from "../../src/purl.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const FIELD_ORDER = [
  "id",
  "ecosystem",
  "purl",
  "vers",
  "event",
  "title",
  "summary",
  "severity",
  "replacement",
  "deadline",
  "sources",
  "provenance",
  "migration",
  "usage",
];

/** A rule with its fields in the order registry files use, so drafts and registry rules diff cleanly. */
export function canonicalRule<Rule extends object>(rule: Rule): Rule {
  const entries = Object.entries(rule).filter(([, value]) => value !== undefined);
  const rank = (key: string) => {
    const index = FIELD_ORDER.indexOf(key);
    return index === -1 ? FIELD_ORDER.length : index;
  };
  entries.sort(([left], [right]) => rank(left) - rank(right) || left.localeCompare(right));
  return Object.fromEntries(entries) as Rule;
}

/** Every accepted legacy generic identity, mapped to the canonical identity that replaces it. */
export function canonicalByLegacy(): Map<string, string> {
  return new Map(
    Array.from(createCanonicalAliases()).flatMap(([canonical, legacy]) =>
      parsePurl(canonical).type === "generic" ? [] : [[legacy, canonical] as const],
    ),
  );
}

let canonicalIdentities: ReadonlyMap<string, string> | undefined;

/** Rewrites a legacy identity to its canonical PURL and keeps the version, qualifiers and subpath. */
export function rewritePurl(
  purl: string,
  aliases: ReadonlyMap<string, string> = (canonicalIdentities ??=
    canonicalByLegacy()),
): string {
  const parsed = parsePurl(purl);
  const target = aliases.get(purlIdentity(parsed));
  if (!target) return purl;
  const { type: _type, namespace: _namespace, name: _name, ...coordinates } = parsed;
  return formatPurl({ ...coordinates, ...parsePurl(target) });
}

/** A draft rule that names its component and replacements by canonical identity, so weekly runs never bring legacy keys back. */
export function canonicalIdentityRule<Rule extends { purl: string; replacements?: readonly { purl: string }[] }>(
  rule: Rule,
): Rule {
  const purl = rewritePurl(rule.purl);
  if (!rule.replacements) return purl === rule.purl ? rule : { ...rule, purl };
  return {
    ...rule,
    purl,
    replacements: rule.replacements.map((entry) => ({ ...entry, purl: rewritePurl(entry.purl) })),
  };
}

export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export type { RegistryV2Rule };
