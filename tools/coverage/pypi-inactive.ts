import { metric } from "../metrics/header.js";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isIsoDate, type RegistryV2 } from "../../src/registry.js";
import type { PypiObservations } from "../importers/pypi-audit.js";
import { pypiJsonUrl, type InactiveEvidence } from "../importers/pypi-inactive.js";
import { type TopList } from "./top-lists.js";
import { PYPI_NAME, normalizeProject, simpleUrl } from "../importers/pypi.js";
import { readPypiSelection } from "../importers/selection/pypi-top.js";
import { coversPackage } from "./top-packages.js";

import type { PypiYankedSnapshot } from "../importers/pypi-yanked.js";

export interface PypiObservation {
  name: string;
  evidence?: InactiveEvidence;
  status?: string;
  yanked?: PypiYankedSnapshot;
  errors?: string[];
}

const kinds = ["archived", "deprecated", "quarantined", "inactive-classifier", "summary-notice"] as const;

export function measurePypiInactive(
  selection: TopList,
  date: string,
  observations: readonly PypiObservation[],
  registry: RegistryV2,
  allowPartial = false,
) {
  const selected = new Set(selection.packages.map(({ name }) => name));
  const byName = new Map(observations.map((observation) => [observation.name, observation]));
  if (
    !isIsoDate(date) ||
    observations.length === 0 ||
    (!allowPartial && observations.length !== selected.size) ||
    byName.size !== observations.length ||
    observations.some(({ name }) => !selected.has(name))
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
    const observation = byName.get(name);
    if (!observation) continue;
    const { evidence, status, errors } = observation;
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
    selected: selected.size,
    checked: observations.length,
    complete: observations.length === selected.size && failed.length === 0,
    failed,
    totals,
    missing,
  };
}

/** Complete checkpoints preserve the rank order even after the monthly selection advances. */
export async function selectionForPypiObservations(capture: PypiObservations): Promise<TopList> {
  const { observations, selection, selectionSha256 } = capture;
  if (selection?.count === observations.length) {
    if (
      !/^[0-9a-f]{64}$/u.test(selectionSha256) ||
      !isIsoDate(selection.sourceDate) ||
      !URL.canParse(selection.sourceUrl) ||
      observations.some(({ name }) => !PYPI_NAME.test(name) || normalizeProject(name) !== name)
    ) {
      throw new Error("Invalid PyPI observation ranking.");
    }
    const { sourceUrl, sourceDate, fetchedAt } = selection;
    return {
      registry: "pypi",
      sourceUrl,
      sourceDate,
      fetchedAt,
      sha256: selectionSha256,
      packages: observations.map(({ name }, index) => ({ name, rank: index + 1 })),
    };
  }
  const current = await readPypiSelection();
  if (selectionSha256 !== current.sha256) throw new Error("PyPI observations belong to a different ranking snapshot.");
  return current;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { positionals, values } = parseArgs({
    options: { partial: { type: "boolean" } },
    allowPositionals: true,
  });
  const [observationsFile, output = "metrics/coverage/pypi-inactive.json"] = positionals;
  if (!observationsFile || positionals.length > 2)
    throw new Error("Usage: pypi-inactive <observations.json> [metrics.json] [--partial]");
  const [capture, registry] = await Promise.all([
    readFile(observationsFile, "utf8").then(JSON.parse) as Promise<PypiObservations>,
    readFile("registry/python.json", "utf8").then(JSON.parse) as Promise<RegistryV2>,
  ]);
  const selection = await selectionForPypiObservations(capture);
  const result = measurePypiInactive(selection, capture.date, capture.observations, registry, values.partial);
  await writeFile(output, JSON.stringify(metric(result), null, 2) + "\n");
}
