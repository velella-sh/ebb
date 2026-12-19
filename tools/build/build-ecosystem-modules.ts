import { buildRegistries } from "./registry-shards.js";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { BUNDLED_ECOSYSTEMS } from "../../src/data-bundle.js";
import { validateRegistryV2 } from "../../src/registry.js";
export function renderEcosystemModule(ecosystem: string): string {
  return `// Generated file - do not edit directly. Run npm run build:ecosystems.
import registry from "../../../registry/${ecosystem}.json" with { type: "json" };
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";

export const ecosystem = ${JSON.stringify(ecosystem)} as const;

// Keep the generated module isolated from the public JSON object. The loader
// attaches compilation metadata to individual rule objects.
const document = structuredClone(registry) as RegistryV2;
export const rules: readonly RegistryV2Rule[] = document.rules;
export const data: RegistryV2 = { ...document, rules: [...rules] };

export default rules;
`;
}

export function buildEcosystemModules(root = process.cwd()): void {
  const targetDir = resolve(root, "src/data/ecosystems");
  mkdirSync(targetDir, { recursive: true });

  for (const ecosystem of BUNDLED_ECOSYSTEMS) {
    const jsonPath = resolve(root, `registry/${ecosystem}.json`);
    validateRegistryV2(readFileSync(jsonPath, "utf8"));
    writeFileSync(resolve(targetDir, `${ecosystem}.ts`), renderEcosystemModule(ecosystem), "utf8");
  }

  // Also write an index module
  const indexImports = BUNDLED_ECOSYSTEMS.map(
    (eco) =>
      `import { default as ${eco.replace(/-/g, "_")}_rules, data as ${eco.replace(/-/g, "_")}_data } from "./${eco}.js";`,
  ).join("\n");

  const indexMap = BUNDLED_ECOSYSTEMS.map(
    (eco) =>
      `  ${JSON.stringify(eco)}: { rules: ${eco.replace(/-/g, "_")}_rules, data: ${eco.replace(/-/g, "_")}_data },`,
  ).join("\n");

  const indexContent = `// Generated file - do not edit directly. Run npm run build:ecosystems.
import type { RegistryV2, RegistryV2Rule } from "../../registry.js";
${indexImports}

export interface EcosystemModule {
  rules: readonly RegistryV2Rule[];
  data: RegistryV2;
}

export const ecosystems: Readonly<Record<string, EcosystemModule>> = {
${indexMap}
};
`;

  writeFileSync(resolve(targetDir, "index.ts"), indexContent, "utf8");
  console.log(`Generated ${BUNDLED_ECOSYSTEMS.length} ecosystem data modules in ${targetDir}`);
}

// TypeScript emits these modules one directory deeper than their original sources.
function linkBuiltEcosystemModules(): void {
  for (const ecosystem of BUNDLED_ECOSYSTEMS) {
    const path = resolve("dist/src/data/ecosystems", `${ecosystem}.js`);
    const source = readFileSync(path, "utf8");
    const original = `"../../../registry/${ecosystem}.json"`;
    const rewritten = `"../../../../registry/${ecosystem}.json"`;
    if (source.includes(original)) {
      writeFileSync(path, source.replace(original, rewritten));
    } else if (!source.includes(rewritten)) {
      throw new Error(`Missing registry import in ${path}`);
    }
  }
}

const isMain =
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("build-ecosystem-modules.ts") || process.argv[1].endsWith("build-ecosystem-modules.js"));

if (isMain) {
  buildRegistries(process.cwd());
  if (process.argv[2] === "--link-built") linkBuiltEcosystemModules();
  else buildEcosystemModules();
}
