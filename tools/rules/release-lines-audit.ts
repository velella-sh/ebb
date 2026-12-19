/** Inventory grouped release rules and compare reviewed line lists without editing registry data. */
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { defaultRuleFiles } from "../../src/rule-lint.js";
import { type RegistryV2Rule, validateRegistryV2 } from "../../src/registry.js";
import { releaseLineFromVers } from "../../src/rule-versions.js";
import { parseVersLenient } from "../../src/vers.js";
import { checkRuntimeCoverage } from "../coverage/runtimes.js";

export function auditReleaseLines(rules: readonly RegistryV2Rule[]) {
  const grouped = [];
  const misleadingTitles = [];
  for (const rule of rules) {
    // Action runtime retirements already have a separate reviewed major-coverage inventory.
    if (rule.ecosystem === "github-actions") continue;
    const line = releaseLineFromVers(rule.vers);
    const row = { id: rule.id, purl: rule.purl, vers: rule.vers };
    if (line && line.id !== "*") {
      if (/\band older\b/i.test(rule.title)) misleadingTitles.push(row);
      continue;
    }
    const { constraints } = parseVersLenient(rule.vers);
    const upperBoundOnly =
      constraints.some(({ comparator }) => comparator === "<" || comparator === "<=") &&
      constraints.every(({ comparator }) => comparator === "<" || comparator === "<=" || comparator === "!=");
    const dates = Object.entries(rule["x-release-line-deadlines"] ?? {});
    if (dates.length > 0 || upperBoundOnly || /(?:-and-older$|below)/.test(rule.id)) {
      grouped.push({ ...row, lineDates: Object.fromEntries(dates) });
    }
  }
  const withDates = grouped.filter(({ lineDates }) => Object.keys(lineDates).length > 0).length;
  return { counts: { withDates, withoutDates: grouped.length - withDates }, grouped, misleadingTitles };
}

async function main() {
  const rules = [];
  for (const file of await defaultRuleFiles()) {
    rules.push(...validateRegistryV2(await readFile(file, "utf8")).rules);
  }
  const coverage = await checkRuntimeCoverage();
  console.log(JSON.stringify({ ...auditReleaseLines(rules), coverage }, null, 2));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
