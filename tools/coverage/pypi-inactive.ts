import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isIsoDate, type RegistryV2 } from "../../src/registry.js";
import { pypiJsonUrl, type InactiveEvidence } from "../importers/pypi-inactive.js";
import { type TopList } from "./top-lists.js";
import { simpleUrl } from "../importers/pypi.js";
import { readPypiSelection } from "../importers/selection/pypi-top.js";
import { coversPackage } from "./top-packages.js";

export interface PypiObservation {
  name: string;
  evidence?: InactiveEvidence;
  status?: string;
  errors?: string[];
}

const kinds = ["archived", "deprecated", "quarantined", "inactive-classifier", "summary-notice"] as const;

export function measurePypiInactive(
  selection: TopList,
  date: string,
  observations: readonly PypiObservation[],
  registry: RegistryV2,
) {
  const byName = new Map(observations.map((observation) => [observation.name, observation]));
  if (
    !isIsoDate(date) ||
    observations.length !== selection.packages.length ||
    byName.size !== observations.length ||
    selection.packages.some(({ name }) => !byName.has(name))
  ) {
    throw new Error("A dated observation is required for every PyPI project in the selection.");
  }
  const totals = Object.fromEntries(kinds.map((kind) => [kind, { flagged: 0, covered: 0 }])) as Record<
    (typeof kinds)[number],
    { flagged: number; covered: number }
  >;
  const missing: { name: string; rank: number; kind: string; source: string; reason: string }[] = [];
  const failed: { name: string; reasons: string[] }[] = [];
  for (const { name, rank } of selection.packages) {
    const { evidence, status, errors } = byName.get(name)!;
    if (errors?.length) failed.push({ name, reasons: errors });
    const kind =
      status === "archived" || status === "deprecated" || status === "quarantined"
        ? status
        : evidence?.classifier
          ? "inactive-classifier"
          : evidence?.notice
            ? "summary-notice"
            : undefined;
    if (kind === undefined) continue;
    totals[kind].flagged++;
    if (coversPackage(registry.rules, `pkg:pypi/${name}`, evidence?.version)) {
      totals[kind].covered++;
      continue;
    }
    missing.push({
      name,
      rank,
      kind,
      source: kind === "inactive-classifier" || kind === "summary-notice" ? pypiJsonUrl(name) : simpleUrl(name),
      reason: !evidence?.version
        ? "Latest release metadata unavailable for a version-specific coverage check."
        : "No rule matches the latest release.",
    });
  }
  return {
    date,
    snapshot: { date: selection.sourceDate, url: selection.sourceUrl, sha256: selection.sha256 },
    checked: observations.length,
    failed,
    totals,
    missing,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [, , observationsFile, output = "metrics/coverage/pypi-inactive.json"] = process.argv;
  if (!observationsFile) throw new Error("Usage: pypi-inactive <observations.json> [metrics.json]");
  const [{ date, selectionSha256, observations }, selection, registry] = await Promise.all([
    readFile(observationsFile, "utf8").then(JSON.parse) as Promise<{
      date: string;
      selectionSha256: string;
      observations: PypiObservation[];
    }>,
    readPypiSelection(),
    readFile("registry/python.json", "utf8").then(JSON.parse) as Promise<RegistryV2>,
  ]);
  if (selectionSha256 !== selection.sha256)
    throw new Error("PyPI observations belong to a different ranking snapshot.");
  const result = measurePypiInactive(selection, date, observations, registry);
  await writeFile(output, JSON.stringify(result, null, 2) + "\n");
}
