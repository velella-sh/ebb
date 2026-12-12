import type { RegistryV2Rule } from "../../src/registry.js";

export interface Target {
  ruleId: string;
  line: string;
  releaseLine?: string;
}

export type Selector =
  | { kind: "json-pointer"; pointer: string }
  | { kind: "html-table"; lineHeader: string; dateHeader: string; dateFormat?: "month-first" | "iso-range-end" }
  | { kind: "text-near"; pattern: string; requiredText?: string; policySource?: string };

export type Locator = Selector & { targets: Target[]; claimOnly?: true };
export type Locators = Record<string, Locator[]>;

/** Date monitoring ignores selectors used only to replay undated lifecycle claims. */
export function dateLocators(locators: Locators): Locators {
  return Object.fromEntries(
    Object.entries(locators)
      .map(([url, selectors]) => [url, selectors.filter(({ claimOnly }) => !claimOnly)] as const)
      .filter(([, selectors]) => selectors.length),
  );
}

export function validateLocators(locators: Locators, rules: readonly RegistryV2Rule[]): void {
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  for (const rule of rules) {
    const sources = rule["x-release-line-sources"];
    if (!sources) continue;
    const lines = Object.keys(rule["x-release-line-deadlines"] ?? {});
    if (
      !lines.length ||
      Object.keys(sources).length !== lines.length ||
      lines.some((line) => !rule.sources.some(({ url }) => url === sources[line]))
    )
      throw new Error(`${rule.id} must map every dated release line to a cited source`);
  }
  for (const [url, selectors] of Object.entries(locators)) {
    const source = new URL(url);
    if (source.protocol !== "https:" || source.username || source.password)
      throw new Error(`Invalid source URL ${url}`);
    const seen = new Set<string>();
    for (const selector of selectors) {
      switch (selector.kind) {
        case "json-pointer":
          if (!selector.pointer.startsWith("/") || !selector.pointer.includes("{line}"))
            throw new Error(`Invalid pointer for ${url}`);
          break;
        case "html-table":
          if (!selector.lineHeader || !selector.dateHeader || selector.lineHeader === selector.dateHeader)
            throw new Error(`Invalid columns for ${url}`);
          break;
        case "text-near":
          if (!selector.pattern.includes("{line}")) throw new Error(`Missing line marker for ${url}`);
          new RegExp(selector.pattern.replaceAll("{line}", "test"), "giu");
          break;
        default:
          throw new Error(`Unknown selector for ${url}`);
      }
      if (!selector.targets.length) throw new Error(`Empty selector for ${url}`);
      for (const target of selector.targets) {
        const rule = byId.get(target.ruleId);
        if (!rule) throw new Error(`Unknown rule ${target.ruleId}`);
        if (!rule.sources.some((evidence) => evidence.url === url || evidence.archiveUrl === url)) {
          throw new Error(`${rule.id} does not cite ${url}`);
        }
        if (
          selector.kind === "text-near" &&
          selector.policySource &&
          (new URL(selector.policySource).protocol !== "https:" ||
            !selector.requiredText ||
            !rule.sources.some((evidence) => evidence.url === selector.policySource))
        )
          throw new Error(`${rule.id} is missing the cited support policy: ${selector.policySource}`);
        const releaseLineSources = rule["x-release-line-sources"];
        if (releaseLineSources && (target.releaseLine === undefined || releaseLineSources[target.releaseLine] !== url))
          throw new Error(`${rule.id} release line ${target.releaseLine} is assigned to another source`);
        if (!target.line.trim()) throw new Error(`Missing source line for ${rule.id}`);
        const key = `${rule.id}:${target.releaseLine ?? ""}`;
        if (seen.has(key)) throw new Error(`Duplicate locator for ${key} on ${url}`);
        seen.add(key);
      }
    }
  }
}

export function datedCoverage(
  locators: Locators,
  rules: readonly RegistryV2Rule[],
): {
  datedRules: number;
  watchedRules: string[];
  missingTargets: string[];
} {
  const dated = rules.filter((rule) => rule.deadline || rule["x-release-line-deadlines"]);
  const rulesById = new Map(dated.map((rule) => [rule.id, rule]));
  const watchedRules = new Set<string>();
  const missingTargets: string[] = [];
  const targetsBySource = new Map<string, Set<string>>();
  for (const [url, selectors] of Object.entries(locators)) {
    const targets = new Set<string>();
    targetsBySource.set(url, targets);
    for (const selector of selectors) {
      for (const target of selector.targets) {
        const rule = rulesById.get(target.ruleId);
        if (!rule) continue;
        const hasDate =
          target.releaseLine === undefined ? rule.deadline : rule["x-release-line-deadlines"]?.[target.releaseLine];
        if (!hasDate) continue;
        targets.add(`${target.ruleId}:${target.releaseLine ?? ""}`);
      }
    }
    for (const rule of dated) {
      // Some vendors remove retired releases from their live calendar. A locator for
      // the rule's exact archive verifies those dates against the retained evidence.
      if (
        rule["x-release-line-sources"] ||
        !rule.sources.some(
          (source) => source.archiveUrl === url || (source.url === url && !locators[source.archiveUrl ?? ""]),
        )
      )
        continue;
      const lines = Object.keys(rule["x-release-line-deadlines"] ?? {});
      const keys = (lines.length ? lines : [""]).map((line) => `${rule.id}:${line}`);
      if (keys.every((key) => targets.has(key))) watchedRules.add(rule.id);
      else missingTargets.push(...keys.filter((key) => !targets.has(key)).map((key) => `${url} ${key}`));
    }
  }
  for (const rule of dated) {
    const sources = rule["x-release-line-sources"];
    if (!sources) continue;
    const uncovered = Object.entries(sources).flatMap(([line, url]) => {
      const key = `${rule.id}:${line}`;
      return typeof url === "string" && targetsBySource.get(url)?.has(key) ? [] : [`${url} ${key}`];
    });
    if (uncovered.length) missingTargets.push(...uncovered);
    else watchedRules.add(rule.id);
  }
  return { datedRules: dated.length, watchedRules: [...watchedRules].sort(), missingTargets: missingTargets.sort() };
}
