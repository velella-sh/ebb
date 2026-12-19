/** Inventory successor coverage for evidence verification without changing any rules. */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import type { RegistryV2Rule } from "../../src/registry.js";
import { needsSuccessor } from "../rule-checks/successor.js";
import { classifySuccessor, type SuccessorKind, successorKinds } from "../../src/successor-text.js";

export { successorKinds };

export const compareText = (a: string, b: string): number => (a < b ? -1 : Number(a > b));

interface CoverageCounts {
  rules: number;
  structured: number;
  noSuccessor: number;
  textOnly: number;
  neither: number;
}

// A citation alone cannot resolve a contradiction in the publisher's notice.
function followUp(rule: RegistryV2Rule) {
  if (rule.replacements?.length) return;
  if (!rule.noSuccessor || !rule.sources.some(({ url }) => url === rule.noSuccessor?.source)) return "cite-absence";
  if (
    rule.replacement?.trim() ||
    /\b(?:use|upgrade|update to|migrate|renamed|replaced by|moved to|in favor of|instead|switch to|bump to)\b/iu.test(
      rule.summary,
    )
  )
    return "review-guidance";
  if (
    !rule.provenance.checks?.some(
      ({ check, result, tool }) =>
        check === "claim-on-source" && result === "pass" && tool === rule.provenance.reviewer,
    )
  )
    return "verify-source";
}

export function auditSuccessors(rules: readonly RegistryV2Rule[]) {
  const counts = Object.fromEntries(successorKinds.map((kind) => [kind, 0])) as Record<SuccessorKind, number>;
  const coverage: CoverageCounts = { rules: rules.length, structured: 0, noSuccessor: 0, textOnly: 0, neither: 0 };
  const rows = [];
  const missing = [];
  const followUps = [];
  const ecosystems: Record<string, CoverageCounts> = Object.create(null);
  for (const rule of [...rules].sort((a, b) => compareText(a.ecosystem, b.ecosystem) || compareText(a.id, b.id))) {
    const ecosystem = (ecosystems[rule.ecosystem] ??= {
      rules: 0,
      structured: 0,
      noSuccessor: 0,
      textOnly: 0,
      neither: 0,
    });
    ecosystem.rules++;
    const action = followUp(rule);
    if (action) followUps.push({ ecosystem: rule.ecosystem, ruleId: rule.id, action });
    const replacement = rule.replacement?.trim();
    const category = rule.replacements?.length
      ? "structured"
      : rule.noSuccessor
        ? "noSuccessor"
        : replacement
          ? "textOnly"
          : "neither";
    ecosystem[category]++;
    coverage[category]++;
    if (needsSuccessor(rule.event, rule.replacements, rule.noSuccessor)) {
      missing.push({ ecosystem: rule.ecosystem, ruleId: rule.id });
    }
    if (category !== "textOnly" || !replacement) continue;
    const classification = classifySuccessor(rule.purl, replacement);
    counts[classification]++;
    rows.push({
      ecosystem: rule.ecosystem,
      ruleId: rule.id,
      purl: rule.purl,
      replacement,
      classification,
      ...(classification === "no-target" ? { reviewNoSuccessor: true } : {}),
    });
  }
  return { rules: rules.length, textOnly: rows.length, counts, coverage, ecosystems, rows, missing, followUps };
}

export function markdownText(value: string): string {
  return value
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/[\\`*_\[\]<>|]/gu, "\\$&")
    .replaceAll(":", "&#58;");
}

async function main(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      registry: { type: "string", default: "registry" },
      json: { type: "boolean" },
      "require-complete": { type: "boolean" },
    },
  });
  const files = (await readdir(values.registry)).filter((file) => file.endsWith(".json")).sort();
  const rules = [];
  for (const file of files) {
    const document = JSON.parse(await readFile(join(values.registry, file), "utf8")) as { rules?: RegistryV2Rule[] };
    if (Array.isArray(document.rules)) rules.push(...document.rules);
  }
  if (!rules.length) throw new Error("No registry rules were loaded.");
  const audit = auditSuccessors(rules);
  if (values["require-complete"] && audit.missing.length > 0) {
    for (const row of audit.missing)
      console.error(`${row.ecosystem}: ${row.ruleId} has no structured successor evidence`);
    process.exitCode = 1;
  }
  if (values.json) {
    console.log(JSON.stringify(audit, null, 2));
    return;
  }
  const lines = [
    "# Successor coverage audit",
    "",
    `${audit.textOnly} of ${audit.rules} rules have a text-only successor field.`,
    "",
    ...successorKinds.map((kind) => `- ${kind}: ${audit.counts[kind]}`),
    "",
    "| Ecosystem | Rules | Structured | Explicit absence | Text-only | Neither |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...Object.entries(audit.ecosystems).map(
      ([name, { rules, structured, noSuccessor, textOnly, neither }]) =>
        `| ${name} | ${rules} | ${structured} | ${noSuccessor} | ${textOnly} | ${neither} |`,
    ),
    "",
    "| Ecosystem | Rule | Follow-up |",
    "| --- | --- | --- |",
    ...audit.followUps.map(
      ({ ecosystem, ruleId, action }) => `| ${markdownText(ecosystem)} | ${markdownText(ruleId)} | ${action} |`,
    ),
    "",
    "| Ecosystem | Rule | Component | Candidate class | Replacement text |",
    "| --- | --- | --- | --- | --- |",
    ...audit.rows.map(
      (row) =>
        `| ${row.ecosystem} | ${row.ruleId} | ${markdownText(row.purl)} | ${row.classification} | ${markdownText(row.replacement)} |`,
    ),
  ];
  console.log(lines.join("\n"));
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
