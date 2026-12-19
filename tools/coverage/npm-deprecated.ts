import { npmPackageName } from "../importers/npm.js";
import { metric } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { purlIdentity } from "../../src/purl.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { NPM_SELECTION, validateSelection, type NpmSelection } from "../importers/selection/npm-top.js";
import type { DraftRegistry } from "../importers/types.js";
import { coversPackage } from "./top-packages.js";

type SelectionSample = Pick<NpmSelection, "packages" | "requestedAt" | "window">;

export function npmDeprecationCoverage(
  selection: SelectionSample,
  latest: DraftRegistry,
  versions: DraftRegistry,
  registry: readonly RegistryV2Rule[],
) {
  if (
    latest.importer !== "npm-deprecated" ||
    versions.importer !== "npm-deprecated-versions" ||
    latest.observedAt !== versions.observedAt
  )
    throw new Error("Expected both npm importer drafts from the same observation day.");
  const picked = new Set(selection.packages.map(({ name }) => name));
  const deprecated = registry.filter(
    ({ event, usage, id }) => event === "deprecated" && (id.startsWith("npm.package.") || !usage?.length),
  );
  let deprecations = 0;
  let covered = 0;
  let replacements = 0;
  for (const draft of latest.rules) {
    const item = draft["x-npm"];
    if (!item || typeof item.latest !== "string") throw new Error(`Missing latest observation in ${draft.id}.`);
    if (!picked.has(npmPackageName(draft.purl).toLowerCase())) continue;
    deprecations++;
    const purl = purlIdentity(draft.purl);
    if (!coversPackage(deprecated, purl, item.latest)) continue;
    covered++;
    if (
      coversPackage(
        deprecated.filter(({ replacements }) => replacements?.length),
        purl,
        item.latest,
      )
    )
      replacements++;
  }
  let majorRanges = 0;
  let coveredMajorRanges = 0;
  for (const draft of versions.rules) {
    const item = draft["x-npm"];
    if (
      !item ||
      !Array.isArray(item.versions) ||
      item.versions.length === 0 ||
      !item.versions.every((version) => typeof version === "string")
    ) {
      throw new Error(`Missing major range observations in ${draft.id}.`);
    }
    if (!picked.has(npmPackageName(draft.purl).toLowerCase())) continue;
    const purl = purlIdentity(draft.purl);
    majorRanges++;
    if (item.versions.every((version) => coversPackage(deprecated, purl, version))) coveredMajorRanges++;
  }
  return {
    selectionDate: selection.requestedAt,
    downloadWindow: selection.window,
    observedAt: latest.observedAt,
    selected: selection.packages.length,
    deprecatedAtLatest: deprecations,
    covered,
    percentCovered: deprecations ? (100 * covered) / deprecations : null,
    coveredWithStructuredReplacement: replacements,
    deprecatedMajorRanges: majorRanges,
    coveredMajorRanges,
  };
}

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      selection: { type: "string" },
      latest: { type: "string" },
      versions: { type: "string" },
      out: { type: "string" },
    },
  });
  if (!values.latest || !values.versions) throw new Error("Pass --latest FILE and --versions FILE.");
  const json = async (path: string) => JSON.parse(await readFile(path, "utf8"));
  const [selection, latest, versions, registry] = await Promise.all([
    json(values.selection ?? NPM_SELECTION) as Promise<NpmSelection>,
    json(values.latest) as Promise<DraftRegistry>,
    json(values.versions) as Promise<DraftRegistry>,
    json("registry/npm.json") as Promise<RegistryV2>,
  ]);
  validateSelection(selection, selection.packages.length);
  const output =
    JSON.stringify(metric(npmDeprecationCoverage(selection, latest, versions, registry.rules)), null, 2) + "\n";
  if (values.out === undefined) process.stdout.write(output);
  else await writeFile(values.out, output);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
