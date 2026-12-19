import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BUNDLED_ECOSYSTEMS } from "../../src/data/ecosystems.js";
import type { RegistryV2 } from "../../src/registry.js";
import type { PackFile } from "../build/pack-minify.js";
import type { RuleKind } from "../rule-checks/gates.js";
import { ruleKind } from "../rule-checks/machine/claim.js";

interface Allowance {
  packed: number;
  unpacked: number;
  maxRuleBytes: number;
}

export interface SizeBudgetConfig {
  sizeBudget: number;
  unpackedSizeBudget?: number;
  npmSize?: {
    overhead: { packed: number; unpacked: number };
    perRule: Record<RuleKind, Allowance>;
  };
}

export function readSizeBudget(root = "."): SizeBudgetConfig {
  return JSON.parse(readFileSync(join(root, "package.json"), "utf8")).ebb as SizeBudgetConfig;
}

export function registryPackageBudgets(config: SizeBudgetConfig, registries: ReadonlyMap<string, RegistryV2>) {
  const valid = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0;
  if (!valid(config.sizeBudget) || (!config.npmSize && !valid(config.unpackedSizeBudget))) {
    throw new Error("Set positive integer ebb.sizeBudget and ebb.unpackedSizeBudget values in package.json");
  }
  const policy = config.npmSize;
  if (!policy) {
    return { packed: config.sizeBudget, unpacked: config.unpackedSizeBudget!, ruleErrors: [] };
  }
  const ruleErrors: string[] = [];
  let { packed, unpacked } = policy.overhead;
  if (![packed, unpacked].every(valid)) throw new Error("Invalid ebb.npmSize overhead");
  for (const kind of ["registry-flag", "vendor-page"] as const) {
    const allowance = policy.perRule[kind];
    if (!allowance || ![allowance.packed, allowance.unpacked, allowance.maxRuleBytes].every(valid)) {
      throw new Error(`Invalid ebb.npmSize allowance for ${kind}`);
    }
  }
  for (const { rules } of registries.values()) {
    for (const rule of rules) {
      const kind = ruleKind(rule, []);
      const allowance = policy.perRule[kind];
      packed += allowance.packed;
      unpacked += allowance.unpacked;
      const bytes = Buffer.byteLength(JSON.stringify(rule));
      if (bytes > allowance.maxRuleBytes) {
        ruleErrors.push(`${rule.id}: ${bytes} bytes exceeds ${kind} rule limit of ${allowance.maxRuleBytes} bytes`);
      }
    }
  }
  return { packed: Math.min(config.sizeBudget, packed), unpacked, ruleErrors };
}

export function packagedRegistries(files: readonly PackFile[], root = "."): Map<string, RegistryV2> {
  const paths = new Set(files.map(({ path }) => path));
  return new Map(
    BUNDLED_ECOSYSTEMS.filter((name) => paths.has(`registry/${name}.json`)).map((name) => [
      name,
      JSON.parse(readFileSync(join(root, "registry", `${name}.json`), "utf8")) as RegistryV2,
    ]),
  );
}

export function registryBytes(files: readonly PackFile[], registries: ReadonlyMap<string, RegistryV2>) {
  const sizes = new Map(files.map(({ path, size }) => [path, size]));
  return [...registries].map(([name, { rules }]) => {
    const file = `registry/${name}.json`;
    const bytes = (sizes.get(file) ?? 0) + (sizes.get(`dist/src/registry-index/${name}.json`) ?? 0);
    return { file, rules: rules.length, bytes, bytesPerRule: rules.length ? Math.round(bytes / rules.length) : 0 };
  });
}

if (process.argv[1]?.endsWith("/size-budget.js") && process.argv[2]) {
  const root = process.argv[2];
  const files = BUNDLED_ECOSYSTEMS.map((name) => ({ path: `registry/${name}.json`, size: 0 }));
  const { packed, unpacked, ruleErrors } = registryPackageBudgets(
    readSizeBudget(root),
    packagedRegistries(files, root),
  );
  if (ruleErrors.length) throw new Error(ruleErrors.join("\n"));
  console.log(`packed_budget=${packed}\nunpacked_budget=${unpacked}`);
}
