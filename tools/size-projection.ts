import { writeFileSync } from "node:fs";
import { importerGrowth, readRegistries, syntheticRegistries } from "../bench/fixtures/scale.js";
import { ruleKind } from "./rule-checks/machine/claim.js";
import { packRelease } from "./pack-minify.js";

export function measureFields(registries = readRegistries()) {
  const groups = {
    "registry-flag": { rules: 0, bytes: 0, maxRuleBytes: 0, fieldBytes: {} as Record<string, number> },
    "vendor-page": { rules: 0, bytes: 0, maxRuleBytes: 0, fieldBytes: {} as Record<string, number> },
  };
  for (const { rules } of registries.values()) {
    for (const rule of rules) {
      const group = groups[ruleKind(rule, [])];
      const bytes = Buffer.byteLength(JSON.stringify(rule));
      group.rules++;
      group.bytes += bytes;
      group.maxRuleBytes = Math.max(group.maxRuleBytes, bytes);
      for (const [field, value] of Object.entries(rule)) {
        const fieldBytes = Buffer.byteLength(JSON.stringify({ [field]: value })) - 2;
        group.fieldBytes[field] = (group.fieldBytes[field] ?? 0) + fieldBytes;
      }
    }
  }
  return groups;
}

if (process.argv[1]?.endsWith("/size-projection.js")) {
  const originals = readRegistries();
  const projections = [10_000, 30_000, 100_000].map((rules) => {
    const registries = syntheticRegistries(originals, rules);
    const full = packRelease({ registries, compact: false });
    const compact = packRelease({ registries, compact: true });
    return {
      rules,
      rulesByEcosystem: Object.fromEntries([...registries].map(([ecosystem, { rules }]) => [ecosystem, rules.length])),
      full: { packedBytes: full.size, unpackedBytes: full.unpackedSize },
      compact: { packedBytes: compact.size, unpackedBytes: compact.unpackedSize },
    };
  });
  const result = { seed: 0xebb, importerGrowth, fields: measureFields(originals), projections };
  writeFileSync(process.argv[2] ?? "metrics/size/projection-2026-12.json", `${JSON.stringify(result, null, 2)}\n`);
}
