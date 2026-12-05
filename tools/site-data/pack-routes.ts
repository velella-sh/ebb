import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { deriveRuleSlug, routeIdsDigest, type PackedRoutes } from "../../src/site-routes.js";
import { BUNDLED_ECOSYSTEMS, purlToEcosystems } from "../../src/data/load.js";
import { purlIdentity } from "../../src/purl.js";
import { reviewedThrough } from "../../src/data-source.js";
import { publicRuleRoutes } from "./public-rule-routes.js";

export function unpackSignedCatalogue(source: string): Map<string, string> {
  const routes = new Map<string, string>();
  for (const line of source.split("\n")) {
    const [prefix, ...entries] = line.split(" ");
    for (const entry of entries) {
      const [suffix, slug] = entry.split(":");
      const id = prefix ? `${prefix}.${suffix}` : suffix!;
      routes.set(id, slug ?? deriveRuleSlug(id));
    }
  }
  return routes;
}

export function packRuleRoutes(routes: ReadonlyMap<string, string>, baseline: readonly string[]): PackedRoutes {
  const bundled = new Set(baseline);
  return {
    baseline: routeIdsDigest(baseline),
    excluded: baseline.filter((id) => !routes.has(id)),
    additional: [...routes.keys()].filter((id) => !bundled.has(id)).sort(),
    overrides: Object.fromEntries([...routes].filter(([id, slug]) => deriveRuleSlug(id) !== slug)),
  };
}

/** @internal Record the exact owners where type routing alone can hide rules. */
function registryOwnerOverrides(registries: Iterable<readonly [string, unknown]>): Record<string, string[]> {
  const owners = new Map<string, string[]>();
  for (const [ecosystem, content] of registries) {
    const rules = (content as { rules?: unknown[] } | null | undefined)?.rules;
    if (!Array.isArray(rules)) continue;
    for (const rule of rules as { purl?: string }[]) {
      if (typeof rule?.purl !== "string") continue;
      const identity = purlIdentity(rule.purl);
      const current = owners.get(identity);
      if (!current) owners.set(identity, [ecosystem]);
      else if (!current.includes(ecosystem)) current.push(ecosystem);
    }
  }
  return Object.fromEntries(
    [...owners].filter(([identity, actual]) => {
      const inferred = purlToEcosystems(identity);
      return actual.some((ecosystem) => !inferred.includes(ecosystem));
    }),
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const registry = await Promise.all(
    BUNDLED_ECOSYSTEMS.map(async (ecosystem) => {
      const document = JSON.parse(
        await readFile(new URL(`../../../registry/${ecosystem}.json`, import.meta.url), "utf8"),
      ) as {
        rules: { id: string }[];
      };
      return [ecosystem, document] as const;
    }),
  );
  const baseline = [...new Set(registry.flatMap(([, document]) => document.rules.map((rule) => rule.id)))].sort();
  const packed: PackedRoutes = {
    ...packRuleRoutes(unpackSignedCatalogue(publicRuleRoutes), baseline),
    reviewedThrough: reviewedThrough(registry.map(([, document]) => document)),
    registryOwners: registryOwnerOverrides(registry),
    registryDigests: registry
      .map(([, document]) =>
        Buffer.from(routeIdsDigest(document.rules.map((rule) => rule.id).sort()), "hex").toString("base64url"),
      )
      .join(""),
  };
  await writeFile(new URL("../../src/public-rule-routes.json", import.meta.url), JSON.stringify(packed) + "\n");
}
