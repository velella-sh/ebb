import { metric } from "../metrics/header.js";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { configureActiveData, getActiveDataSync } from "../../src/data-source.js";
import { isIsoDate } from "../../src/registry.js";
import { type DatedRule, type Mapping, ebbCycles, ebbDates } from "./ebb-side.js";
import { type Field, type Snapshot, fields, productIds } from "./fetch.js";

export const outcomes = [
  "agree",
  "agree at coarser precision",
  "differ",
  "missing in Ebb",
  "missing in endoflife.date",
  "not comparable",
] as const;
export type Outcome = (typeof outcomes)[number];

export interface Row {
  product: string;
  cycle: string;
  field: Field;
  ebb: DatedRule[];
  upstream: string | null;
  ebbPolicy: string | null;
  upstreamPolicy: string | null;
  outcome: Outcome;
}

export interface Report {
  ebbDataVersion: string;
  fetchedAt: string;
  responseHashes: Record<string, string>;
  products: string[];
  rows: Row[];
}

export function classifyDates(mapped: boolean, ebb: DatedRule[], upstream: string | null): Outcome {
  if (!mapped) return "not comparable";
  const values = [...new Set(ebb.map(({ date }) => date))];
  if (values.length > 1) return "not comparable";
  const left = values[0];
  const valid = (date: string) => isIsoDate(date) || /^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/u.test(date);
  if ((left && !valid(left)) || (upstream && !valid(upstream)) || (!left && !upstream)) return "not comparable";
  if (!left) return "missing in Ebb";
  if (!upstream) return "missing in endoflife.date";
  if (left === upstream && isIsoDate(left)) return "agree";
  const precision = Math.min(left.length, upstream.length);
  return left.slice(0, precision) === upstream.slice(0, precision) ? "agree at coarser precision" : "differ";
}

export function summarize(rows: Row[]) {
  const counts = Object.fromEntries(outcomes.map((outcome) => [outcome, 0])) as Record<Outcome, number>;
  for (const { outcome } of rows) counts[outcome]++;
  const compared = counts.agree + counts["agree at coarser precision"] + counts.differ;
  return { compared, counts };
}

export function compare(
  snapshot: Snapshot,
  mapping: Record<string, Mapping>,
  ebbDataVersion: string,
  samples: Map<string, string>,
  getDates = ebbDates,
  getCycles = ebbCycles,
): Report {
  const products = [...snapshot.products].sort((a, b) => a.product.localeCompare(b.product, "en"));
  return {
    ebbDataVersion,
    fetchedAt: snapshot.fetchedAt,
    responseHashes: Object.fromEntries(products.map(({ product, sha256 }) => [product, sha256])),
    products: products.map(({ product }) => product),
    rows: products.flatMap(({ product, cycles, policy }) => {
      const match = mapping[product];
      if (!match) throw new Error(`Missing benchmark mapping for ${product}`);
      const releases = new Map(cycles.map((cycle) => [cycle.name, cycle]));
      for (const name of getCycles(match)) {
        if (!releases.has(name)) {
          releases.set(name, {
            name,
            latest: null,
            released: null,
            dates: { eol: null, support: null, extendedSupport: null },
          });
        }
      }
      return [...releases.values()]
        .sort((a, b) => a.name.localeCompare(b.name, "en"))
        .flatMap((cycle) =>
          fields.map((field): Row => {
            const ebb = getDates(match, cycle, field, samples.get(`${match.purl}:${cycle.name}`));
            const upstream = cycle.dates[field];
            return {
              product,
              cycle: cycle.name,
              field,
              ebb,
              upstream,
              ebbPolicy: match.policy,
              upstreamPolicy: policy,
              outcome: classifyDates(
                (match.fields[field]?.length ?? 0) > 0 &&
                  (!match.packageVersions || cycle.name in match.packageVersions),
                ebb,
                upstream,
              ),
            };
          }),
        );
    }),
  };
}

async function readSamples(): Promise<Map<string, string>> {
  const dir = "tools/coverage/expected";
  const samples = new Map<string, string>();
  for (const file of (await readdir(dir)).filter((name) => basename(name).endsWith(".json")).sort()) {
    const data = JSON.parse(await readFile(join(dir, file), "utf8")) as {
      purl?: string;
      lines?: { id: string; sampleVersion?: string }[];
    };
    if (!data.purl || !Array.isArray(data.lines)) continue;
    for (const { id, sampleVersion } of data.lines) {
      if (sampleVersion) samples.set(`${data.purl}:${id.replace(/\.x$/u, "")}`, sampleVersion);
    }
  }
  return samples;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [snapshotPath, output, mode, ...extra] = process.argv.slice(2);
  if (!snapshotPath || !output || (mode !== undefined && mode !== "--recorded") || extra.length)
    throw new Error("Usage: node dist/tools/accuracy/compare.js <snapshot.json> <report.json> [--recorded]");
  const snapshot = JSON.parse(await readFile(snapshotPath, "utf8")) as Snapshot;
  const mapping = JSON.parse(await readFile("tools/accuracy/mapping.json", "utf8")) as Record<string, Mapping>;
  if (mode !== "--recorded") {
    const aliases = JSON.parse(await readFile("registry/aliases.json", "utf8"));
    for (const product of productIds(aliases)) {
      if (!snapshot.products.some((record) => record.product === product))
        throw new Error(`Snapshot missing ${product}`);
    }
  }
  configureActiveData({ pinnedVersion: "bundled" });
  const result = compare(
    snapshot,
    mapping,
    getActiveDataSync().info.reviewedThrough.replaceAll("-", "."),
    await readSamples(),
  );
  await writeFile(output, `${JSON.stringify(metric(result), null, 2)}\n`);
  console.table(
    Object.fromEntries(
      result.products.map((product) => [
        product,
        summarize(result.rows.filter((row) => row.product === product)).counts,
      ]),
    ),
  );
}
