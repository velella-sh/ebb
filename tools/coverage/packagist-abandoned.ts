import { metric } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { purlIdentity } from "../../src/purl.js";
import { validateRegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { PACKAGIST_SELECTION_FILE, parseSelection } from "../importers/selection/packagist-top.js";

export function packagistCoverage(selection: ReturnType<typeof parseSelection>, rules: readonly RegistryV2Rule[]) {
  const wildcardRules = rules.filter((rule) => rule.event === "deprecated" && rule.vers === "vers:composer/*");
  let packageSuccessors = 0;
  let structuredSuccessors = 0;
  let namedReplacements = 0;
  const uncovered: string[] = [];
  for (const [name, flag] of Object.entries(selection.abandoned)) {
    const matching = wildcardRules.filter((rule) => purlIdentity(rule.purl) === `pkg:composer/${name}`);
    if (matching.length === 0) uncovered.push(name);
    if (flag.replacement !== undefined) namedReplacements++;
    if (flag.kind === "package") {
      packageSuccessors++;
      if (
        matching.some((rule) =>
          rule.replacements?.some(
            (entry) => entry.kind === "successor" && purlIdentity(entry.purl) === `pkg:composer/${flag.replacement}`,
          ),
        )
      ) {
        structuredSuccessors++;
      }
    }
  }
  const abandoned = Object.keys(selection.abandoned).length;
  const covered = abandoned - uncovered.length;
  return {
    selectionDate: selection.date,
    selected: selection.names.length,
    abandoned,
    covered,
    percentCovered: abandoned === 0 ? null : Number(((covered / abandoned) * 100).toFixed(2)),
    namedReplacements,
    packageSuccessors,
    structuredSuccessors,
    uncovered,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const selection = parseSelection(JSON.parse(await readFile(PACKAGIST_SELECTION_FILE, "utf8")) as unknown);
  const registry = validateRegistryV2(JSON.parse(await readFile("registry/php.json", "utf8")) as unknown);
  const report = `${JSON.stringify(metric(packagistCoverage(selection, registry.rules)), null, 2)}\n`;
  const output = process.argv[2];
  if (output) await writeFile(output, report);
  else process.stdout.write(report);
}
