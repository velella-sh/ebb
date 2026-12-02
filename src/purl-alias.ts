import { createCanonicalAliases } from "./purl-alias-data.js";

let aliases: ReadonlyMap<string, string> | undefined;

/** Resolves a reviewed canonical repository identity to the unchanged rule identity. @internal */
export function registeredRuleAlias(identity: string): string | undefined {
  if (!identity.startsWith("pkg:github/")) return undefined;
  return (aliases ??= createCanonicalAliases()).get(identity);
}
