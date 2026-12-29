import { readFile, writeFile } from "node:fs/promises";
import {
  classifyPackageMaintenance,
  type PackageMaintenance,
  type PackageMaintenanceEvidence,
} from "../../src/package-maintenance.js";
import { metric } from "../metrics/header.js";
import { isMain } from "../process/exec.js";

export const SAMPLE_FILE = "metrics/precision/package-maintenance-sample.json";
export const RESULT_FILE = "metrics/precision/package-maintenance.json";

interface SampleRow {
  label: PackageMaintenance;
  evidence: PackageMaintenanceEvidence[];
}

export function measure(rows: readonly SampleRow[], asOf: string) {
  const emptyCounts = () => ({ finished: 0, abandoned: 0, unknown: 0 });
  const matrix = { finished: emptyCounts(), abandoned: emptyCounts(), unknown: emptyCounts() };
  for (const row of rows) {
    matrix[row.label][classifyPackageMaintenance(row.evidence, { asOf })]++;
  }

  const rate = (count: number, total: number) => ({ count, total, rate: total ? count / total : null });
  const finishedTotal = matrix.finished.finished + matrix.finished.abandoned + matrix.finished.unknown;
  const abandonedTotal = matrix.abandoned.finished + matrix.abandoned.abandoned + matrix.abandoned.unknown;
  const unknownTotal = matrix.unknown.finished + matrix.unknown.abandoned + matrix.unknown.unknown;
  return {
    matrix,
    finishedAsAbandoned: rate(matrix.finished.abandoned, finishedTotal),
    abandonedAsFinished: rate(matrix.abandoned.finished, abandonedTotal),
    abstainedOnKnown: rate(matrix.finished.unknown + matrix.abandoned.unknown, finishedTotal + abandonedTotal),
    classifiedWithoutClearLabel: rate(matrix.unknown.finished + matrix.unknown.abandoned, unknownTotal),
  };
}

export function report(text: string): string {
  const sample = JSON.parse(text) as { asOf: string; items: SampleRow[] };
  const result = metric({
    schemaVersion: "ebb.package-maintenance-accuracy.v1",
    asOf: sample.asOf,
    sample: SAMPLE_FILE,
    packages: sample.items.length,
    ...measure(sample.items, sample.asOf),
  });
  return JSON.stringify(result, null, 2) + "\n";
}

if (isMain(import.meta.url)) {
  await writeFile(RESULT_FILE, report(await readFile(SAMPLE_FILE, "utf8")));
}
