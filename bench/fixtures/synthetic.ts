import type { RegistryV2 } from "../../src/registry.js";

// Growth scenarios for the 0.2.3 importer cohorts. Most added rules are package
// flags. Vendor feeds expand existing coverage, with Maven/PyPI stored under
// java/python and NuGet/Packagist under dotnet/php.
export const importerGrowth: Readonly<Record<string, number>> = {
  npm: 3000,
  python: 400,
  java: 400,
  dotnet: 800,
  php: 300,
  go: 300,
  rust: 200,
};

export function syntheticRegistries(
  originals: ReadonlyMap<string, RegistryV2>,
  count: number,
  seed = 0xebb,
): Map<string, RegistryV2> {
  // Seed the order within each ecosystem and sample without replacement per cycle.
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const total = [...originals.values()].reduce((sum, registry) => sum + registry.rules.length, 0);
  const added = Object.values(importerGrowth).reduce((sum, value) => sum + value, 0);
  let cumulative = 0;
  let previous = 0;

  return new Map(
    [...originals].map(([ecosystem, registry]) => {
      cumulative += registry.rules.length + (importerGrowth[ecosystem] ?? 0);
      const assigned = Math.round((count * cumulative) / (total + added));
      const size = assigned - previous;
      previous = assigned;
      const pool = [...registry.rules];
      for (let index = pool.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [pool[index], pool[other]] = [pool[other]!, pool[index]!];
      }
      const rules = Array.from({ length: size }, (_, index) => {
        const rule = pool[index % pool.length]!;
        // Registry identities have no version, qualifiers or subpath.
        const suffix = `-scale-${index}`;
        return { ...rule, id: `${rule.id}${suffix}`, purl: `${rule.purl}${suffix}` };
      });
      return [ecosystem, { ...registry, rules }];
    }),
  );
}
