import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { RuleLintResult } from "../../src/rule-lint.js";

export type RuleDocument = Record<string, unknown> & { id: string };

export interface RuleChange {
  file: string;
  rule: RuleDocument;
  before: RuleDocument | undefined;
  /** Set when the diff spans a data release, where earlier gate versions are still valid reviews. */
  release?: boolean;
}

export type RuleCheckResult = Partial<Pick<RuleLintResult, "issues" | "warnings">>;

// Add a check by placing one file here with a default export of this type. Checks run offline and receive
// unvalidated JSON so malformed fields elsewhere in a rule do not stop the rest of the lint output.
export type RuleCheck = (change: RuleChange) => RuleCheckResult;

export async function runRuleChecks(
  changes: readonly RuleChange[],
  directory = fileURLToPath(new URL(".", import.meta.url)),
): Promise<Required<RuleCheckResult>> {
  const result: Required<RuleCheckResult> = { issues: [], warnings: [] };
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!entry.isFile() || !/\.(?:[cm]?js|ts)$/.test(entry.name) || /^(?:index|gates)\.|\.d\.ts$/.test(entry.name))
      continue;
    const { default: check } = (await import(pathToFileURL(resolve(directory, entry.name)).href)) as {
      default: RuleCheck;
    };
    if (typeof check !== "function") throw new Error(`Rule check ${entry.name} must export a default function.`);
    for (const change of changes) {
      const { issues = [], warnings = [] } = check(change);
      result.issues.push(...issues);
      result.warnings.push(...warnings);
    }
  }
  return result;
}
