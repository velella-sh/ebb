import { createCanonicalAliases } from "./purl-alias-data.js";

let aliases: ReadonlyMap<string, string> | undefined;

/** Resolves the other identity in a reviewed canonical/legacy pair. @internal */
export function registeredRuleAlias(identity: string): string | undefined {
  if (!identity.startsWith("pkg:github/") && !identity.startsWith("pkg:generic/")) return undefined;
  if (!aliases) {
    const pairs = createCanonicalAliases();
    aliases = new Map([...pairs, ...Array.from(pairs, ([canonical, legacy]) => [legacy, canonical] as const)]);
  }
  return aliases.get(identity);
}

/** Resolves former generic service identities without broadening lookup's registered-type PURL matching. @internal */
export function genericRuleAlias(identity: string): string | undefined {
  if (!identity.startsWith("pkg:generic/")) return undefined;
  const alias = registeredRuleAlias(identity);
  return alias?.startsWith("pkg:generic/") ? alias : undefined;
}
