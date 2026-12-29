import type { PackedIndex, VerdictRule } from "../../src/packed/packed-index.js";
import type { RegistryV2 } from "../../src/registry.js";
import { encodeRegistry } from "./pack-compact.js";

/** Only release staging can select the new wire format. Enable for the 0.2.5 rollout. */
export const compactNpmRegistry = true;

export function packRegistry(registry: RegistryV2, compact = compactNpmRegistry) {
  const { rules, ...header } = compact ? encodeRegistry(registry) : registry;
  const dictionary = "strings" in header ? header.strings : undefined;
  const prefix = `${JSON.stringify(header).slice(0, -1)},"rules":[`;
  let offset = Buffer.byteLength(prefix);
  const index: PackedIndex[number][] = [];
  const records = registry.rules.map((rule, position) => {
    const json = JSON.stringify(rules[position]);
    const length = Buffer.byteLength(json);
    const { id, purl, vers, ecosystem, event, deadline, usage } = rule;
    const row: VerdictRule = {
      id,
      purl,
      vers,
      ecosystem,
      event,
      ...(deadline === undefined ? {} : { deadline }),
      ...(usage === undefined ? {} : { usage }),
      ...(rule.runtimeSupport && { runtimeSupport: rule.runtimeSupport }),
      ...(rule.unmaintainedEvidence && { unmaintainedEvidence: rule.unmaintainedEvidence }),
      ...(rule.endOfLifeMonth && { endOfLifeMonth: rule.endOfLifeMonth }),
      ...(rule.usageScope && { usageScope: rule.usageScope }),
      ...(rule.releaseLineDeadlines && { releaseLineDeadlines: rule.releaseLineDeadlines }),
    };
    index.push([row, offset, length]);
    offset += length + 1;
    return json;
  });
  return {
    json: `${prefix}${records.join(",")}]}`,
    index: JSON.stringify({
      ...(dictionary && { dictionary }),
      ...(registry.runtimeSupport && { runtimeSupport: registry.runtimeSupport }),
      ...(registry.unmaintained && { unmaintained: registry.unmaintained }),
      ...(registry.supportStatements && { supportStatements: registry.supportStatements }),
      rows: index,
    }),
  };
}
