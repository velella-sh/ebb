import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isoDate } from "../importers/canonical.js";
import { policies as declared } from "../importers/security-md.js";
import { rollingPolicies } from "../importers/support-policies.js";
import { metric } from "../metrics/header.js";
import type { RegistryV2Rule } from "../../src/registry.js";

export const METRIC = "metrics/coverage/rolling-support-policies.json";

/** How much of the rolling policies the declared SECURITY.md lines already answer, and what is left to derive. */
export function rollingSupportCoverage(rules: readonly RegistryV2Rule[]) {
  const products = rollingPolicies.map(({ product, shape, first }) => {
    const ended = rules.filter(
      (rule) => rule.purl === `pkg:npm/${product}` && (rule.event === "end-of-life" || rule.event === "end-of-support"),
    );
    const fromDeclared = ended.filter((rule) => rule.provenance.importer === "security-md-lines").length;
    return {
      product,
      shape: shape.kind,
      declaredLineRules: fromDeclared,
      otherLineRules: ended.length - fromDeclared,
      derivedFromLine: first,
    };
  });
  const declaredProducts = declared.map(({ name }) => name);
  return {
    declared: {
      products: declaredProducts,
      lineRules: rules.filter((rule) => rule.provenance.importer === "security-md-lines").length,
      overlap: declaredProducts.filter((name) => products.some(({ product }) => product === name)),
    },
    items: products,
  };
}

async function main() {
  const registry: { rules: RegistryV2Rule[] } = JSON.parse(await readFile("registry/npm.json", "utf8"));
  const report = metric({
    measuredAt: isoDate(new Date()),
    commit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    ...rollingSupportCoverage(registry.rules),
  });
  await writeFile(METRIC, `${JSON.stringify(report, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
