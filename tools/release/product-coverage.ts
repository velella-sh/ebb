/** Replay the frozen catalog crosswalk against either published npm archive, offline. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { decodeRegistry } from "../../src/packed/compact-registry.js";
import { isComponentRule, type RegistryV2 } from "../../src/registry.js";

export const coveragePath = "metrics/coverage/products-0.2.9.json";

interface Catalog {
  products: number;
  categories: Record<string, string[]>;
  identities: Record<string, string[]>;
}

export function measure(catalog: Catalog, rules: Set<string>, histories: Set<string>) {
  const products = Object.values(catalog.categories).flat();
  assert.equal(products.length, catalog.products);
  assert.equal(new Set(products).size, products.length);
  for (const name of Object.keys(catalog.identities)) assert.ok(products.includes(name), name);

  const covered: string[] = [];
  const historyOnly: string[] = [];
  const excluded: string[] = [];
  const byCategory = Object.entries(catalog.categories).map(([category, names]) => {
    let lifecycle = 0,
      history = 0;
    for (const name of names) {
      const purls = catalog.identities[name] ?? [];
      if (purls.some((purl) => rules.has(purl))) {
        covered.push(name);
        lifecycle++;
      } else if (purls.some((purl) => histories.has(purl))) {
        historyOnly.push(name);
        history++;
      } else excluded.push(name);
    }
    return {
      category,
      products: names.length,
      lifecycle,
      historyOnly: history,
      excluded: names.length - lifecycle - history,
    };
  });
  return {
    lifecycle: covered.length,
    historyOnly: historyOnly.length,
    byCategory,
    covered,
    historyOnlyProducts: historyOnly,
    excluded,
  };
}

export function archiveCoverage(catalog: Catalog, archive: string) {
  const temp = mkdtempSync(join(tmpdir(), "ebb-coverage-"));
  try {
    execFileSync("tar", ["-xzf", archive, "-C", temp, "package/registry", "package/package.json"]);
    const read = (file: string) => JSON.parse(readFileSync(join(temp, "package", file), "utf8"));
    const rules = new Set<string>();
    for (const file of readdirSync(join(temp, "package/registry")).filter((f) => f.endsWith(".json"))) {
      const registry = decodeRegistry(read("registry/" + file)) as RegistryV2;
      if (registry.schemaVersion !== "ebb.registry.v2") continue;
      for (const rule of registry.rules) if (isComponentRule(rule)) rules.add(rule.purl);
    }
    const version = read("package.json").version;
    const history = version === "0.2.8" ? [] : read("registry/tables/release-history.json").products;
    const histories = new Set<string>(history.flatMap((product: { purls: string[] }) => product.purls));
    return { version, ...measure(catalog, rules, histories) };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [candidate, baseline] = process.argv.slice(2);
  if (!candidate) throw Error("Expected the candidate tarball and optionally the published 0.2.8 tarball");
  const report = JSON.parse(readFileSync(coveragePath, "utf8"));
  if (baseline) {
    assert.equal(createHash("sha256").update(readFileSync(baseline)).digest("hex"), report.baselineSha256);
    assert.deepEqual(archiveCoverage(report.catalog, baseline), report.baseline);
  }
  assert.deepEqual(archiveCoverage(report.catalog, candidate), report.candidate);
  console.log(
    JSON.stringify({
      products: report.catalog.products,
      baseline: report.baseline.lifecycle,
      candidate: report.candidate.lifecycle,
    }),
  );
}
