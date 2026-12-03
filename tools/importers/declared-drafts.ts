import { fileURLToPath } from "node:url";
import { isComponentRule, type RegistryV2Rule } from "../../src/registry.js";
import { milestoneNames } from "../../src/validate/declaration.js";
import { declarationRangesOverlap } from "../../src/validate/semantic.js";
import { parseVers } from "../../src/vers.js";
import { loadRegistries } from "../check-sources.js";
import { declarationRule } from "../lifecycle-declaration.js";
import { isoDate } from "./canonical.js";
import type { DeclaredCandidate } from "./declared-candidates.js";
import { declarationIndexEntry } from "./declared-index.js";
import { readValidatedDeclarations } from "./declared-validate.js";
import { compareClaims } from "./disagreements.js";
import type { DraftRule, Importer } from "./types.js";

const registryDirectory = fileURLToPath(new URL("../../../registry/", import.meta.url));
const observation = (event: RegistryV2Rule["event"]) => (event === "scheduled-end-of-life" ? "end-of-life" : event);

/** Drafts rules for review. The only output is the standard importer artifact. */
export function declaredImporter(
  options: {
    readonly candidates?: readonly DeclaredCandidate[];
    readonly registryRules?: readonly RegistryV2Rule[];
  } = {},
): Importer {
  return {
    id: "declared",
    ecosystem: "declared",
    description: "Lifecycle declarations pinned to npm and PyPI release commits",
    provenanceMethod: "upstream",
    sources: [
      { title: "npm package metadata", url: "https://registry.npmjs.org/" },
      { title: "PyPI package metadata", url: "https://pypi.org/" },
    ],
    async import(context) {
      const registered =
        options.registryRules ?? (await loadRegistries(registryDirectory)).flatMap(({ registry }) => registry.rules);
      const { declarations, notes } = await readValidatedDeclarations(context, options.candidates);
      const day = isoDate(context.now);
      const rules: DraftRule[] = [];
      const imported = (rule: RegistryV2Rule) =>
        rule.provenance.importer === this.id || rule.ecosystem === this.ecosystem;
      for (const { declaration, source } of declarations) {
        if (declaration.cle) notes.push(`Skipped ${declaration.component}: CLE-only declaration at ${source.url}.`);
        const existing = registered.filter((rule) => rule.purl === declaration.component && isComponentRule(rule));
        for (const line of declaration.lines ?? []) {
          for (const key of milestoneNames) {
            const value = line[key];
            if (value === undefined) continue;
            const draft = declarationRule(declaration.component, line.versions, key, value, {
              ecosystem: this.ecosystem,
              url: source.url,
              observedAt: day,
              reviewedAt: day,
            });
            if (!draft) continue;

            const sameMilestone = existing.filter((rule) => observation(rule.event) === observation(draft.event));
            const previous = sameMilestone.find((rule) => imported(rule) && rule.vers === draft.vers);
            const range = parseVers(draft.vers);
            const overlapping = sameMilestone.filter(
              (rule) => !imported(rule) && declarationRangesOverlap(range, parseVers(rule.vers)),
            );
            for (const rule of overlapping) {
              const conflict = compareClaims({ importer: this.id, rule: draft }, { importer: rule.ecosystem, rule });
              const outcome =
                draft.deadline !== rule.deadline && conflict
                  ? `disagreement on ${conflict.fields.join(" and ")}`
                  : "the same deadline";
              notes.push(
                `Held ${draft.id}: ${draft.purl} (${draft.vers}, ${draft.event}, ${draft.deadline}) at ${source.url} overlaps ${rule.id} (${rule.vers}, ${rule.event}, ${rule.deadline ?? "no deadline"}) with ${outcome}. Review ${rule.sources.map(({ url }) => url).join(", ")}.`,
              );
            }
            if (overlapping.length === 0) rules.push(previous ? { ...draft, id: previous.id } : draft);
            else if (previous) {
              const { provenance: _provenance, ...unchanged } = previous;
              rules.push({ ...unchanged, ecosystem: this.ecosystem });
            }
          }
        }
      }
      return {
        rules,
        notes,
        declarationEntries: declarations.map(({ declaration, source }) =>
          declarationIndexEntry(declaration, source, day),
        ),
      };
    },
  };
}
