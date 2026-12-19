import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { isComponentRule, type RegistryV2Rule } from "../../src/registry.js";
import { milestoneNames } from "../../src/validate/declaration.js";
import { declarationRangesOverlap } from "../../src/validate/semantic.js";
import { parseVers } from "../../src/vers.js";
import { loadRegistries } from "../sources/check-sources.js";
import { declarationRule } from "../rules/lifecycle-declaration.js";
import { isoDate } from "./canonical.js";
import { DECLARED_CANDIDATES, autoCandidates, readSelection, type DeclaredCandidate } from "./declared-candidates.js";
import { declarationIndexEntry, readDeclarationIndex } from "./declared-index.js";
import { readValidatedDeclarations } from "./declared-validate.js";
import { compareClaims } from "./disagreements.js";
import type { DraftRule, Importer } from "./types.js";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
const registryDirectory = `${repositoryRoot}registry/`;
const observation = (event: RegistryV2Rule["event"]) => (event === "scheduled-end-of-life" ? "end-of-life" : event);

/**
 * Drafts rules from every project that publishes a valid declaration. Candidates come from the seed list,
 * the popular package selection and the index, so adding a project needs no manual step. Drafts go through
 * the promotion gates, not a review queue.
 */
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
      const candidates =
        options.candidates ??
        autoCandidates(
          await readSelection(repositoryRoot),
          (await readDeclarationIndex(repositoryRoot)).map(({ component }) => component),
          process.env.EBB_ISSUE_CANDIDATES
            ? [...DECLARED_CANDIDATES, ...JSON.parse(await readFile(process.env.EBB_ISSUE_CANDIDATES, "utf8"))]
            : undefined,
          {
            size: Number(process.env.EBB_DECLARED_BATCH ?? 800),
            turn: Math.floor(context.now.getTime() / (7 * 24 * 3600 * 1000)),
          },
        );
      const { declarations, notes, absent } = await readValidatedDeclarations(context, candidates);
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
            if (source.form === "lifecycle.json") {
              const index = declaration.lines?.indexOf(line) ?? -1;
              const planned = typeof value !== "string";
              draft.sources = draft.sources.map((entry) => ({
                ...entry,
                pointer: `/lines/${index}/${key}${planned ? "/date" : ""}`,
              }));
            }

            const sameMilestone = existing.filter((rule) => observation(rule.event) === observation(draft.event));
            const previous = sameMilestone.find((rule) => imported(rule) && rule.vers === draft.vers);
            const range = parseVers(draft.vers);
            const overlapping = sameMilestone.filter(
              (rule) => !imported(rule) && declarationRangesOverlap(range, parseVers(rule.vers)),
            );
            // A vendor or registry rule with the same range and event is not a second rule. The declaration
            // becomes its first source and the other source stays as the second one.
            const same = overlapping.filter((rule) => rule.vers === draft.vers);
            const merged = same.length === 1 && overlapping.length === 1 ? same[0] : undefined;
            for (const rule of overlapping) {
              const conflict = compareClaims({ importer: this.id, rule: draft }, { importer: rule.ecosystem, rule });
              const outcome =
                draft.deadline !== rule.deadline && conflict
                  ? `disagreement on ${conflict.fields.join(" and ")}`
                  : "the same deadline";
              if (merged) {
                notes.push(
                  `Merged ${draft.id} into ${rule.id}: the declaration at ${source.url} gives ${draft.deadline} and ${rule.sources.map(({ url }) => url).join(", ")} gives ${rule.deadline ?? "no deadline"} (${outcome}).`,
                );
                continue;
              }
              notes.push(
                `Held ${draft.id}: ${draft.purl} (${draft.vers}, ${draft.event}, ${draft.deadline}) at ${source.url} overlaps ${rule.id} (${rule.vers}, ${rule.event}, ${rule.deadline ?? "no deadline"}) with ${outcome}. Review ${rule.sources.map(({ url }) => url).join(", ")}.`,
              );
            }
            if (merged) {
              const { provenance: _provenance, ...rest } = merged;
              rules.push({
                ...rest,
                ecosystem: this.ecosystem,
                ...(draft.deadline ? { deadline: draft.deadline } : {}),
                ...(draft.confidence ? { confidence: draft.confidence } : {}),
                ...(draft.confidenceNote ? { confidenceNote: draft.confidenceNote } : {}),
                sources: [...draft.sources, ...merged.sources.filter(({ url }) => url !== source.url)],
              });
            } else if (overlapping.length === 0) rules.push(previous ? { ...draft, id: previous.id } : draft);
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
        declarationsAbsent: absent.map(({ component, commit }) => ({ component, commit })),
      };
    },
  };
}
