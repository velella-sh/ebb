import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { RegistryV2Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import {
  checkMappings,
  endedImageLines,
  existingImageRules,
  readContainerTagInputs,
  validateImageSelection,
  type ImageMapping,
  type ImageSelection,
  type ImageTagSnapshot,
} from "../importers/container-tags.js";

/** Compute baseline coverage from the exact committed definition snapshot and registry. */
export function containerTagsCoverage(
  selection: ImageSelection,
  snapshot: ImageTagSnapshot,
  mappings: Record<string, ImageMapping>,
  rules: readonly RegistryV2Rule[],
) {
  validateImageSelection(selection);
  checkMappings(selection, mappings, rules);
  const selected = selection.images.filter(({ status }) => status !== "none");
  const files = new Map(snapshot.files.map((file) => [file.name, file]));
  if (
    selection.commit !== snapshot.commit ||
    selection.observedAt !== snapshot.observedAt ||
    selected.length !== snapshot.files.length ||
    selected.some(({ name, blob }) => files.get(name)?.blob !== blob)
  ) {
    throw new Error("Container tag snapshot does not match the reviewed selection.");
  }
  const withRules = new Set(rules.map(({ purl }) => purl));
  const lines = endedImageLines(snapshot, mappings, rules);
  const missing = lines.flatMap((entry) => {
    const existing = existingImageRules(entry, rules);
    const tags = entry.tags
      .filter(({ tag }) => !existing.some((rule) => versContains(rule.vers, tag)))
      .map(({ tag }) => tag);
    return tags.length ? [{ image: entry.name, line: entry.line, productRule: entry.claim.id, tags }] : [];
  });
  return {
    officialImagesCommit: snapshot.commit,
    observedAt: snapshot.observedAt,
    officialImages: selection.images.length,
    withVendorPolicy: selected.length,
    withRules: selection.images.filter(({ name }) => withRules.has(`pkg:docker/library/${name}`)).length,
    endedLinesWithDeclaredTags: lines.length,
    endedLinesMissingRules: missing,
    policyImagesWithoutRules: selected
      .filter(({ name }) => !withRules.has(`pkg:docker/library/${name}`))
      .map(({ name, reason }) => ({
        image: name,
        reason: lines.some((entry) => entry.name === name)
          ? "Dated declared image tags await reviewed rule evidence."
          : (reason ?? "No declared tag met a linked product rule with a verified release-line end date."),
      })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { selection, mappings, rules } = await readContainerTagInputs();
  const snapshot = JSON.parse(
    await readFile(new URL("../../../tools/importers/selection/official-image-tags.json", import.meta.url), "utf8"),
  ) as ImageTagSnapshot;
  process.stdout.write(`${JSON.stringify(containerTagsCoverage(selection, snapshot, mappings, rules), null, 2)}\n`);
}
