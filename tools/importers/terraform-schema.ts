import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";

export const providerNames = ["aws", "azurerm", "google"] as const;
export type TerraformProvider = (typeof providerNames)[number];
export const blockKinds = ["resource_schemas", "data_source_schemas"] as const;
export type BlockKind = (typeof blockKinds)[number];

interface RawAttribute {
  deprecated?: boolean;
  description?: string;
  nested_type?: { attributes?: Record<string, RawAttribute> };
}

interface RawBlock {
  deprecated?: boolean;
  description?: string;
  attributes?: Record<string, RawAttribute>;
  block_types?: Record<string, { block: RawBlock }>;
}

interface RawSchema {
  format_version?: string;
  provider_schemas?: Record<string, Partial<Record<BlockKind, Record<string, { block: RawBlock }>>>>;
}

interface LifecycleFlag {
  deprecated?: true;
  description?: string;
}

interface TrimmedBlock extends LifecycleFlag {
  attributes: Record<string, LifecycleFlag>;
}

export interface ProviderSnapshot {
  provider: TerraformProvider;
  version: string;
  sha256: string;
  resource_schemas: Record<string, TrimmedBlock>;
  data_source_schemas: Record<string, TrimmedBlock>;
}

export function isProvider(value: string): value is TerraformProvider {
  return providerNames.some((provider) => provider === value);
}

function flag(value: RawAttribute | RawBlock): LifecycleFlag {
  if (value.deprecated !== true) return {};
  return value.description ? { deprecated: true, description: value.description } : { deprecated: true };
}

function recordAttributes(
  attributes: Record<string, RawAttribute> | undefined,
  prefix: string,
  result: Record<string, LifecycleFlag>,
): void {
  for (const [name, attribute] of Object.entries(attributes ?? {})) {
    const path = `${prefix}${name}`;
    result[path] = flag(attribute);
    recordAttributes(attribute.nested_type?.attributes, `${path}.`, result);
  }
}

function collectAttributes(block: RawBlock, prefix: string, result: Record<string, LifecycleFlag>): void {
  recordAttributes(block.attributes, prefix, result);
  for (const [name, child] of Object.entries(block.block_types ?? {})) {
    collectAttributes(child.block, `${prefix}${name}.`, result);
  }
}

function trimBlocks(schemas: Record<string, { block: RawBlock }>): Record<string, TrimmedBlock> {
  return Object.fromEntries(
    Object.entries(schemas)
      .sort(([a], [b]) => a.localeCompare(b, "en"))
      .map(([name, { block }]) => {
        const attributes: Record<string, LifecycleFlag> = Object.create(null) as Record<string, LifecycleFlag>;
        collectAttributes(block, "", attributes);
        return [name, { ...flag(block), attributes: Object.fromEntries(Object.entries(attributes).sort()) }];
      }),
  );
}

export function trimSchema(
  input: RawSchema,
  provider: TerraformProvider,
  version: string,
  sha256: string,
): ProviderSnapshot {
  const schema = input.provider_schemas?.[`registry.terraform.io/hashicorp/${provider}`];
  if (!input.format_version?.startsWith("1.") || !schema?.resource_schemas || !schema.data_source_schemas) {
    throw new Error(`Missing HashiCorp ${provider} resource/data source schemas or unsupported schema format`);
  }
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error("Expected a stable version and the provider package SHA-256");
  }
  return {
    provider,
    version,
    sha256,
    resource_schemas: trimBlocks(schema.resource_schemas),
    data_source_schemas: trimBlocks(schema.data_source_schemas),
  };
}

export async function readProviderSnapshots(directory: string): Promise<ProviderSnapshot[]> {
  const files = (await readdir(directory)).filter((file) => file.endsWith(".json")).sort();
  if (!files.length) throw new Error("No Terraform schema snapshots found");
  return Promise.all(
    files.map(async (file) => JSON.parse(await readFile(join(directory, file), "utf8")) as ProviderSnapshot),
  );
}

if (process.argv[1] && basename(process.argv[1]) === "terraform-schema.js") {
  const [provider, version, sha256, source, output] = process.argv.slice(2);
  if (!provider || !isProvider(provider) || !version || !sha256 || !source || !output) {
    throw new Error("Usage: terraform-schema <provider> <version> <package sha256> <source.json> <output.json>");
  }
  const input = JSON.parse(await readFile(source, "utf8")) as RawSchema;
  await writeFile(output, `${JSON.stringify(trimSchema(input, provider, version, sha256))}\n`);
}
