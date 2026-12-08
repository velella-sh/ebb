import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeRegistry } from "../../src/packed/compact-registry.js";
import { BUNDLED_ECOSYSTEMS } from "../../src/data/ecosystems.js";
import { formatPurl, parsePurl } from "../../src/purl.js";
import type { RegistryV2 } from "../../src/registry.js";

export function readRegistries(root = "."): Map<string, RegistryV2> {
  return new Map(
    BUNDLED_ECOSYSTEMS.map((ecosystem) => [
      ecosystem,
      decodeRegistry(JSON.parse(readFileSync(join(root, "registry", `${ecosystem}.json`), "utf8"))) as RegistryV2,
    ]),
  );
}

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
        const purl = parsePurl(rule.purl);
        const suffix = `-scale-${index}`;
        const name = `${purl.name}${suffix}`;
        return { ...rule, id: `${rule.id}${suffix}`, purl: formatPurl({ ...purl, name }) };
      });
      return [ecosystem, { ...registry, rules }];
    }),
  );
}
