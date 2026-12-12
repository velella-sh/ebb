import type { RegistryV2Rule } from "../../src/registry.js";
import { vendorPhasePair } from "./vendor-lines.js";
import { componentRangeKey } from "./diff.js";

/** Keep an incumbent's stable ID and editorial ownership. Conflicting new
 * claims may enter only once the evidence gates no longer report a conflict. */
export function retainedRule(draft: RegistryV2Rule, rules: readonly RegistryV2Rule[]): string | undefined {
  return rules.find((rule) =>
    rule.id === draft.id
      ? rule.provenance.importer !== draft.provenance.importer
      : componentRangeKey(rule) === componentRangeKey(draft) &&
        !(draft.provenance.importer?.match(/^(?:distro|vendor)-/u) && vendorPhasePair(draft, rule)),
  )?.id;
}
