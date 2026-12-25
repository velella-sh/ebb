// Behaviour cases for lifecycle rules, written as data: "this purl at this version is judged by exactly these
// rules". They check what a rule means, not how a scanner finds the package, so they need nothing but Ebb.
//
//   cases/<ecosystem>.json: { "cases": [{ "purl": "pkg:generic/nodejs", "version": "20.11.0", "rules": ["nodejs.runtime.eol-20"] }] }
//
// An empty list means no matching rule. Symbol rules require an explicit browser symbol identity.

import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { registeredRuleAlias } from "../../src/purl-alias.js";
import { purlIdentity } from "../../src/purl.js";
import { isBrowserSymbolRule, isSourceUsageRule, registryV2Issues, validateRegistryV2 } from "../../src/registry.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { versContains } from "../../src/vers/index.js";

export interface RuleCase {
  purl: string;
  version: string;
  /** Every rule id that must match, sorted; no other rule may match. */
  rules: string[];
  scope?: "source";
  /** `module.symbol` a source file uses. Judged by symbol rules only; listed under `symbols` in a case file. */
  symbol?: string;
}

export interface RuleCaseFailure {
  file: string;
  case: RuleCase;
  actual: string[];
}

export interface RuleCaseResult {
  /** Cases checked. */
  checked: number;
  failures: RuleCaseFailure[];
}

/** Every valid rule registry under `<root>/registry`. A file that does not validate is skipped: lint reports it. */
export async function registryRules(root: string): Promise<RegistryV2Rule[]> {
  const rules: RegistryV2Rule[] = [];
  for (const name of (await readdir(join(root, "registry"))).sort()) {
    if (!name.endsWith(".json")) continue;
    const value = JSON.parse(await readFile(join(root, "registry", name), "utf8")) as { schemaVersion?: unknown };
    if (value.schemaVersion === "ebb.registry.v2" && registryV2Issues(value).length === 0)
      rules.push(...validateRegistryV2(value).rules);
  }
  return rules;
}

function isSymbolRule(rule: RegistryV2Rule): boolean {
  return rule.usage?.some((matcher) => matcher.kind === "symbol") ?? false;
}

/** The sorted rule IDs that apply to a component or to its source at the target version. */
export function matchingRules(
  rules: readonly RegistryV2Rule[],
  purl: string,
  version: string,
  scope?: "source",
  symbol?: string,
): string[] {
  const requested = purlIdentity(purl);
  const identity = rules.some((rule) => purlIdentity(rule.purl) === requested)
    ? requested
    : (registeredRuleAlias(requested) ?? requested);
  return rules
    .filter((rule) => {
      const sourceRule = isSourceUsageRule(rule);
      const applies =
        symbol !== undefined
          ? rule.usage?.some(
              (matcher) =>
                matcher.kind === "symbol" && [matcher.module, matcher.symbol].filter(Boolean).join(".") === symbol,
            )
          : scope === "source"
            ? sourceRule
            : !sourceRule && (!isSymbolRule(rule) || isBrowserSymbolRule(rule));
      return applies && purlIdentity(rule.purl) === identity && versContains(rule.vers, version);
    })
    .map((rule) => rule.id)
    .sort((left, right) => left.localeCompare(right));
}

/** Index one immutable registry snapshot for repeated case evaluation. */
export function caseMatcher(rules: readonly RegistryV2Rule[]) {
  const identities = new Map<string, RegistryV2Rule[]>();
  for (const rule of rules) {
    const identity = purlIdentity(rule.purl);
    const entries = identities.get(identity) ?? [];
    entries.push(rule);
    identities.set(identity, entries);
  }
  return (item: RuleCase): string[] => {
    const identity = purlIdentity(item.purl);
    const candidates = identities.get(identity) ?? identities.get(registeredRuleAlias(identity) ?? "") ?? [];
    return matchingRules(candidates, identity, item.version, item.scope, item.symbol);
  };
}

function isRuleCase(value: unknown): value is RuleCase {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.purl === "string" &&
    typeof item.version === "string" &&
    (item.scope === undefined || item.scope === "source") &&
    Array.isArray(item.rules) &&
    item.rules.every((id) => typeof id === "string")
  );
}

/** Reads `cases/*.json`; a malformed file throws with its name. `symbols` adds the symbol cases, which `check` cannot judge. */
export async function readCases(root: string, symbols = false): Promise<Map<string, RuleCase[]>> {
  const files = new Map<string, RuleCase[]>();
  let names: string[];
  try {
    names = (await readdir(join(root, "cases"))).filter((name) => name.endsWith(".json")).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return files;
    throw error;
  }
  for (const name of names) {
    const path = `cases/${name}`;
    const value = JSON.parse(await readFile(join(root, path), "utf8")) as { cases?: unknown; symbols?: unknown };
    if (!Array.isArray(value.cases) || !value.cases.every(isRuleCase))
      throw new Error(`${path} must hold { "cases": [{ "purl", "version", "rules": [...] }] }`);
    const extra = value.symbols ?? [];
    if (!Array.isArray(extra) || !extra.every((item) => isRuleCase(item) && typeof item.symbol === "string"))
      throw new Error(`${path} "symbols" must hold [{ "purl", "version", "symbol", "rules": [...] }]`);
    files.set(path, symbols ? [...value.cases, ...(extra as RuleCase[])] : value.cases);
  }
  return files;
}

/**
 * Checks the cases against the registry. With `ruleIds`, only cases that name one of those rules, or whose purl one
 * of them covers, are checked: the cases a rule change can break.
 */
export async function checkCases(root: string, ruleIds?: ReadonlySet<string>): Promise<RuleCaseResult> {
  const rules = await registryRules(root);
  const touched =
    ruleIds === undefined
      ? undefined
      : new Set(rules.filter((rule) => ruleIds.has(rule.id)).map((rule) => purlIdentity(rule.purl)));
  const match = caseMatcher(rules);
  let checked = 0;
  const failures: RuleCaseFailure[] = [];
  for (const [file, cases] of await readCases(root, true)) {
    for (const item of cases) {
      if (
        ruleIds !== undefined &&
        touched !== undefined &&
        !item.rules.some((id) => ruleIds.has(id)) &&
        !touched.has(purlIdentity(item.purl))
      )
        continue;
      checked += 1;
      const actual = match(item);
      const expected = [...item.rules].sort((left, right) => left.localeCompare(right));
      if (actual.join("\n") !== expected.join("\n")) failures.push({ file, case: item, actual });
    }
  }
  return { checked, failures };
}

export function renderCaseFailure(failure: RuleCaseFailure): string {
  const expected = failure.case.rules.length === 0 ? "no rule" : failure.case.rules.join(", ");
  const actual = failure.actual.length === 0 ? "no rule" : failure.actual.join(", ");
  return `${failure.file}: ${failure.case.purl}@${failure.case.version} expected ${expected}, got ${actual}`;
}
