import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CONFIDENCE_LEVELS, confidenceOf, type RuleConfidence } from "../src/confidence.js";
import { validateRegistryV2, type RegistryV2Rule } from "../src/registry.js";
import { defaultRuleFiles } from "../src/rule-lint.js";
import { allowedConfidence, confidenceIssues } from "./rule-checks/confidence.js";

export function proposeConfidence(
  rule: RegistryV2Rule,
  raise = false,
): { current: RuleConfidence; updated: RegistryV2Rule; reason: string } {
  const current = confidenceOf(rule);
  const allowed = allowedConfidence(rule);
  const written = rule.confidence;
  const proposed =
    written === undefined || raise || CONFIDENCE_LEVELS.indexOf(written) < CONFIDENCE_LEVELS.indexOf(allowed.level)
      ? allowed.level
      : written;
  const reason = allowed.missing.join(", ") || "the recorded evidence meets all confirmed criteria";
  if (proposed === written && (proposed === "confirmed" || rule.confidenceNote?.trim())) {
    return { current, updated: rule, reason };
  }

  const updated = { ...rule, confidence: proposed };
  if (proposed !== "confirmed") {
    const explanation =
      proposed !== allowed.level
        ? `Explicit ${proposed} level retained. Allowed level is ${allowed.level}: ${reason}.`
        : `${reason.charAt(0).toUpperCase()}${reason.slice(1)}.`;
    updated.confidenceNote = explanation + (rule.confidenceNote?.trim() ? ` Prior note: ${rule.confidenceNote}` : "");
  }
  return { current, updated, reason };
}

function markdownCell(text: string): string {
  return text.replaceAll("|", "&#124;").replace(/\r?\n/g, " ");
}

export async function assignConfidence(
  files: string[],
  { write = false, raise = false, check = false }: { write?: boolean; raise?: boolean; check?: boolean } = {},
): Promise<{ table: string; changed: number; violations: string[] }> {
  const tables = [];
  const violations = [];
  const outputs = [];
  let changed = 0;
  for (const file of files) {
    const registry = validateRegistryV2(await readFile(file, "utf8"));
    const proposals = registry.rules.map((rule) => proposeConfidence(rule, raise));
    const updated = { ...registry, rules: proposals.map(({ updated }) => updated) };
    if (check) {
      for (const rule of registry.rules) {
        for (const issue of confidenceIssues(file, rule, true)) violations.push(`${issue.ruleId}: ${issue.message}`);
      }
    }
    const changedHere = proposals.filter(({ updated }, index) => updated !== registry.rules[index]).length;
    changed += changedHere;
    tables.push(
      [
        `## ${relative(process.cwd(), resolve(file))}`,
        "| Rule | Previous level | Proposed level | Evidence |",
        "|---|---|---|---|",
        ...proposals.map(
          ({ current, updated, reason }) =>
            `| ${markdownCell(updated.id)} | ${current} | ${updated.confidence} | ${markdownCell(reason)} |`,
        ),
      ].join("\n"),
    );
    if (write && changedHere > 0) {
      validateRegistryV2(updated);
      outputs.push({ file, updated });
    }
  }

  for (const { file, updated } of outputs) {
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, `${JSON.stringify(updated, null, 2)}\n`, { flag: "wx" });
      await rename(temporary, file);
    } finally {
      await rm(temporary, { force: true });
    }
  }
  return { table: tables.join("\n\n"), changed, violations };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { values, positionals } = parseArgs({
      options: { write: { type: "boolean" }, raise: { type: "boolean" }, check: { type: "boolean" } },
      allowPositionals: true,
    });
    if (values.check && values.write) throw new Error("Choose --check or --write.");
    const files = positionals.length > 0 ? positionals : await defaultRuleFiles();
    const result = await assignConfidence(files, {
      write: values.write ?? false,
      raise: values.raise ?? false,
      check: values.check ?? false,
    });
    if (!values.check) console.log(result.table);
    if (result.violations.length) {
      console.error(result.violations.join("\n"));
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
