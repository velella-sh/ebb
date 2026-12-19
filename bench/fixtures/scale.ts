import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeRegistry } from "../../src/packed/compact-registry.js";
import { BUNDLED_ECOSYSTEMS } from "../../src/data/ecosystems.js";
export { importerGrowth, syntheticRegistries } from "./synthetic.js";
import type { RegistryV2 } from "../../src/registry.js";

export function readRegistries(root = "."): Map<string, RegistryV2> {
  return new Map(
    BUNDLED_ECOSYSTEMS.map((ecosystem) => [
      ecosystem,
      decodeRegistry(JSON.parse(readFileSync(join(root, "registry", `${ecosystem}.json`), "utf8"))) as RegistryV2,
    ]),
  );
}
