import { metric } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { validateRegistryV2 } from "../../src/registry.js";
import type { RegistryV2 } from "../../src/registry.js";
import { goModulePurl } from "../importers/go-mod.js";
import { readGoSelection, type GoSelection } from "../importers/selection/go-top.js";
import type { DraftRegistry } from "../importers/types.js";

export interface GoObservations {
  /** Exact names known to have been examined in this draft run. */
  modules: string[];
  drafts: DraftRegistry;
}

export function goModuleCoverage(selection: GoSelection, observations: GoObservations, registry: RegistryV2) {
  const observed = new Set(observations.modules);
  const registryRules = new Map(registry.rules.map((rule) => [rule.id, rule]));
  const draftRules = new Map(observations.drafts.rules.map((rule) => [rule.id, rule]));
  const facts = selection.modules.flatMap(({ module }) => {
    if (!observed.has(module)) return [];
    const key = module
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ".")
      .replace(/\.+$/, "");
    const results = [];
    for (const kind of ["deprecated", "retracted"] as const) {
      const expected = draftRules.get(`go.module.${key}.${kind}`);
      if (!expected || expected.purl !== goModulePurl(module)) continue;
      const actual = registryRules.get(expected.id);
      results.push({
        module,
        kind,
        covered: actual?.event === "deprecated" && actual.purl === expected.purl && actual.vers === expected.vers,
        declaresReplacement: kind === "deprecated" && !!expected.replacements?.length,
        source: expected.sources[0]?.url ?? "",
      });
    }
    return results;
  });
  const deprecations = facts.filter((fact) => fact.kind === "deprecated");
  const retractions = facts.filter((fact) => fact.kind === "retracted");
  const observedModules = selection.modules.filter(({ module }) => observed.has(module)).length;
  return {
    selectionDate: selection.observedAt,
    observedAt: observations.drafts.observedAt,
    selectionSize: selection.modules.length,
    observedModules,
    unobservedModules: selection.modules.length - observedModules,
    deprecatedModules: deprecations.length,
    deprecatedCovered: deprecations.filter((fact) => fact.covered).length,
    deprecationsWithReplacement: deprecations.filter((fact) => fact.declaresReplacement).length,
    retractingModules: retractions.length,
    retractionsCovered: retractions.filter((fact) => fact.covered).length,
    evidence: facts.map((fact) => ({
      ...fact,
      ...(!fact.covered && { reason: "Exact reviewed rule is absent from the bundled Go registry." }),
    })),
    skipped: observations.drafts.notes.filter((note) => note.startsWith("Skipped ")),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [observationsPath, output = "metrics/coverage/go-module-deprecated.json"] = process.argv.slice(2);
  if (!observationsPath)
    throw new Error("Usage: node dist/tools/coverage/go-module-deprecated.js observations.json [output.json]");
  const selection = await readGoSelection();
  const observations = JSON.parse(await readFile(observationsPath, "utf8")) as GoObservations;
  const registry = validateRegistryV2(await readFile("registry/go.json", "utf8"));
  await writeFile(output, JSON.stringify(metric(goModuleCoverage(selection, observations, registry)), null, 2) + "\n");
}
