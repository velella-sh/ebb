import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import {
  canonicalJson,
  computeContentDigest,
  type DataBundle,
  dataBundleShapeProblems,
  sha256Hex,
} from "../../src/data-bundle.js";
import type { PredictionTable } from "../../src/predict.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const ruleColumns = [
  "dataVersion",
  "id",
  "ecosystem",
  "purl",
  "vers",
  "event",
  "deadline",
  "severity",
  "title",
  "summary",
  "url",
  "replacement",
  "requiresNode",
  "requiresPython",
  "confidence",
  "confidenceNote",
  "sourceCheckedAt",
  "sourceStatus",
  "observedAt",
  "reviewedAt",
  "reviewer",
  "provenanceMethod",
  "importer",
  "importerVersion",
  "renamedFrom",
  "sourcesJson",
  "replacementsJson",
  "reviewersJson",
  "migrationJson",
  "usageJson",
  "extensionsJson",
] as const;
const predictionColumns = [
  "dataVersion",
  "predictionDataVersion",
  "purl",
  "line",
  "lineVers",
  "predictedDate",
  "predictedDateLow",
  "predictedDateHigh",
  "predictedDatePrecision",
  "predictionConfidence",
  "method",
  "modelVersion",
  "evidenceJson",
] as const;

type Cell = string | number | null;
type Row = Record<string, Cell>;
type Group = "ecosystem" | "event" | "month";
type AggregateInput = { dataVersion: string; ecosystem: string; event: string; purl: string; deadline: string | null };
type Files = Record<string, string>;

function lexical(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function jsonCell(value: unknown): string | null {
  return value == null ? null : canonicalJson(value);
}

function flatten(rule: RegistryV2Rule, dataVersion: string): Row {
  const { provenance, requires } = rule;
  const extensions = Object.fromEntries(Object.entries(rule).filter(([key]) => key.startsWith("x-")));
  return {
    dataVersion,
    id: rule.id,
    ecosystem: rule.ecosystem,
    purl: rule.purl,
    vers: rule.vers,
    event: rule.event,
    deadline: rule.deadline ?? null,
    severity: rule.severity,
    title: rule.title,
    summary: rule.summary,
    url: rule.url ?? null,
    replacement: rule.replacement ?? null,
    requiresNode: requires?.node ?? null,
    requiresPython: requires?.python ?? null,
    confidence: rule.confidence ?? null,
    confidenceNote: rule.confidenceNote ?? null,
    sourceCheckedAt: rule.sourceCheckedAt ?? null,
    sourceStatus: rule.sourceStatus ?? null,
    observedAt: provenance.observedAt,
    reviewedAt: provenance.reviewedAt,
    reviewer: provenance.reviewer,
    provenanceMethod: provenance.method ?? null,
    importer: provenance.importer ?? null,
    importerVersion: provenance.importerVersion ?? null,
    renamedFrom: rule.renamedFrom ?? null,
    sourcesJson: jsonCell(rule.sources),
    replacementsJson: jsonCell(rule.replacements),
    reviewersJson: jsonCell(provenance.reviewers),
    migrationJson: jsonCell(rule.migration),
    usageJson: jsonCell(rule.usage),
    extensionsJson: Object.keys(extensions).length > 0 ? jsonCell(extensions) : null,
  };
}

function csvCell(value: Cell): string {
  const text = value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function csv(columns: readonly string[], rows: readonly Row[]): string {
  return (
    [columns.join(","), ...rows.map((row) => columns.map((col) => csvCell(row[col] ?? null)).join(","))].join("\n") +
    "\n"
  );
}

function jsonLines(rows: readonly Row[]): string {
  return rows.map((row) => canonicalJson(row) + "\n").join("");
}

function parseBundle(text: string): DataBundle {
  const value: unknown = JSON.parse(text);
  const [problem] = dataBundleShapeProblems(value);
  if (problem) throw new Error(problem);
  const bundle = value as DataBundle;
  const entries = bundle.manifest.files;
  const listed = new Set(entries.map(({ path }) => path));
  if (
    bundle.manifest.ecosystem ||
    listed.size !== entries.length ||
    listed.size !== Object.keys(bundle.files).length ||
    computeContentDigest(entries) !== bundle.manifest.contentDigest
  ) {
    throw new Error("Expected a complete bundle with a consistent manifest.");
  }
  for (const { path, sha256, bytes } of entries) {
    if (!Object.hasOwn(bundle.files, path)) throw new Error(`Missing bundle file ${path}`);
    const content = canonicalJson(bundle.files[path]);
    if (sha256Hex(content) !== sha256 || Buffer.byteLength(content) !== bytes) {
      throw new Error(`Bundle file ${path} does not match its manifest.`);
    }
  }
  return bundle;
}

function exportedRules(bundle: DataBundle): Row[] {
  const rules = bundle.manifest.files.flatMap((entry) => {
    if (entry.kind !== "registry") return [];
    // Preserve the exact published registry, including absent method fields in older signed bundles.
    const registry = bundle.files[entry.path];
    const records = registry?.rules as RegistryV2Rule[] | undefined;
    if (!Array.isArray(records) || records.length !== entry.rules || registry?.ecosystem !== entry.ecosystem) {
      throw new Error(`Registry ${entry.path} does not match its manifest.`);
    }
    return records.map((rule) => flatten(rule, bundle.manifest.version));
  });
  return rules.sort(
    (left, right) =>
      lexical(String(left.ecosystem), String(right.ecosystem)) || lexical(String(left.id), String(right.id)),
  );
}

function aggregateInput(text: string): AggregateInput[] {
  const lines = text.trimEnd().split("\n");
  const rows = lines.map((line, index) => {
    const row: unknown = JSON.parse(line);
    if (typeof row !== "object" || row === null) throw new Error(`Invalid rule on line ${index + 1}.`);
    const { dataVersion, ecosystem, event, purl, deadline } = row as Partial<AggregateInput>;
    if (
      typeof dataVersion !== "string" ||
      !/^\d{4}\.\d{2}\.\d{2}(?:\.[1-9]\d*)?$/.test(dataVersion) ||
      typeof ecosystem !== "string" ||
      !ecosystem ||
      typeof event !== "string" ||
      !event ||
      typeof purl !== "string" ||
      !purl ||
      !(deadline === null || (typeof deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(deadline)))
    ) {
      throw new Error(`Invalid rule on line ${index + 1}.`);
    }
    return { dataVersion, ecosystem, event, purl, deadline };
  });
  const dataVersion = rows[0]?.dataVersion;
  if (rows.some((row) => row.dataVersion !== dataVersion)) throw new Error("Rule rows mix data versions.");
  return rows;
}

export function rebuildAggregates(jsonl: string): Files {
  const rows = aggregateInput(jsonl);
  const files: Files = {};
  const dimensions: Group[] = ["ecosystem", "event", "month"];
  for (const dimension of dimensions) {
    const groups = new Map<string, { rules: number; components: Set<string> }>();
    for (const row of rows) {
      const key = dimension === "month" ? (row.deadline?.slice(0, 7) ?? "undated") : row[dimension];
      const group = groups.get(key) ?? { rules: 0, components: new Set<string>() };
      group.rules += 1;
      group.components.add(row.purl);
      groups.set(key, group);
    }
    files[`counts-by-${dimension}.csv`] = csv(
      ["dataVersion", dimension, "rules", "components"],
      [...groups]
        .sort(([left], [right]) => lexical(left, right))
        .map(([key, counts]) => ({
          dataVersion: rows[0]!.dataVersion,
          [dimension]: key,
          rules: counts.rules,
          components: counts.components.size,
        })),
    );
  }
  return files;
}

export function exportDataset(bundleText: string, predictionsText?: string): Files {
  const bundle = parseBundle(bundleText);
  const { version: dataVersion, schemaVersion, contentDigest, createdAt } = bundle.manifest;
  const rules = exportedRules(bundle);
  const jsonl = jsonLines(rules);
  const files: Files = { "rules.csv": csv(ruleColumns, rules), "rules.jsonl": jsonl, ...rebuildAggregates(jsonl) };
  const manifest: Record<string, unknown> = {
    dataVersion,
    schemaVersion: "ebb.dataset.v1",
    rules: rules.length,
    bundle: { sha256: sha256Hex(bundleText), schemaVersion, contentDigest, createdAt },
  };
  if (predictionsText !== undefined) {
    const table = JSON.parse(predictionsText) as PredictionTable;
    if (table.schemaVersion !== "ebb.prediction.v1" || !Array.isArray(table.predictions)) {
      throw new Error("Expected an ebb.prediction.v1 table.");
    }
    const predictions = [...table.predictions]
      .sort((a, b) => lexical(a.purl, b.purl) || lexical(a.line, b.line))
      .map((row) => ({
        dataVersion,
        predictionDataVersion: row.dataVersion,
        purl: row.purl,
        line: row.line,
        lineVers: row.lineVers,
        predictedDate: row.predictedEnd.date,
        predictedDateLow: row.predictedEnd.low,
        predictedDateHigh: row.predictedEnd.high,
        predictedDatePrecision: row.predictedEnd.precision,
        predictionConfidence: row.confidence,
        method: row.method,
        modelVersion: row.modelVersion,
        evidenceJson: jsonCell(row.evidence),
      }));
    files["predictions.csv"] = csv(predictionColumns, predictions);
    files["predictions.jsonl"] = jsonLines(predictions);
    manifest.predictions = {
      dataVersion: table.dataVersion,
      rows: predictions.length,
      sha256: sha256Hex(predictionsText),
    };
  }
  files["dataset-manifest.json"] = canonicalJson(manifest) + "\n";
  return files;
}

export async function main(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      bundle: { type: "string" },
      rules: { type: "string" },
      predictions: { type: "string" },
      out: { type: "string" },
    },
    allowPositionals: true,
  });
  const [command] = positionals;
  if (positionals.length !== 1 || !values.out) throw new Error("Expected snapshot or rebuild and --out DIRECTORY.");
  let files: Files;
  if (command === "snapshot" && values.bundle && !values.rules) {
    const predictions = values.predictions ? await readFile(values.predictions, "utf8") : undefined;
    files = exportDataset(await readFile(values.bundle, "utf8"), predictions);
  } else if (command === "rebuild" && values.rules && !values.bundle && !values.predictions) {
    files = rebuildAggregates(await readFile(values.rules, "utf8"));
  } else {
    throw new Error("Use snapshot --bundle BUNDLE [--predictions TABLE] or rebuild --rules RULES_JSONL.");
  }
  await mkdir(values.out, { recursive: true });
  for (const [file, text] of Object.entries(files)) await writeFile(join(values.out, file), text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  });
}
