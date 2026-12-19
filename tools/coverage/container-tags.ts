import { metric } from "../metrics/header.js";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { deadlineForVersion, type RegistryV2Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { historicalTagEvidence, readContainerTagHistory } from "../importers/container-tag-history.js";
import { runImporter } from "../importers/run.js";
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
      .filter(
        ({ tag }) =>
          !existing.some(
            (rule) =>
              versContains(rule.vers, tag) &&
              rule.event === entry.claim.event &&
              deadlineForVersion(rule, tag) === entry.claim.deadline,
          ),
      )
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
  const history = historicalTagEvidence(await readContainerTagHistory(), mappings, rules);
  const output =
    process.argv[2] === "--drafts"
      ? await runImporter(
          {
            id: "container-tags",
            ecosystem: "container",
            description: "Historical tag declarations from verified Docker Official Images commits",
            sources: [],
            async import() {
              return history.drafts;
            },
          },
          {
            now: new Date(`${snapshot.observedAt}T12:00:00Z`),
            async fetchText() {
              throw new Error("Historical container coverage is offline.");
            },
          },
        )
      : { ...containerTagsCoverage(selection, snapshot, mappings, rules), historicalTagLines: history.observations };
  process.stdout.write(`${JSON.stringify(process.argv.includes("--drafts") ? output : metric(output), null, 2)}\n`);
}
