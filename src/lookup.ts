/**
 * Rule lookup by PURL or product name over the bundled and active data.
 *
 * @module
 */

import type { EvidenceSource, Severity } from "./domain.js";
import { BUNDLED_ECOSYSTEMS } from "./data-bundle.js";
import { loadDataFile } from "./data-source.js";
import { buildProductPurlIndex, buildPurlIndex, type PurlProductMap, type PurlRuleMap } from "./index-build.js";
import { genericRuleAlias } from "./purl-alias.js";
import { normalizePurl, parsePurl, purlIdentity } from "./purl.js";
import { normalizeProductKey, productNameQuery, productsFromRules, rankProductsForName } from "./product-name.js";
import type { ProductRecord } from "./product-name.js";
import { required } from "./required.js";
import { releaseHistoryFor, type ProductReleaseHistory } from "./release-history.js";
import {
  deadlineForVersion,
  isComponentRule,
  isSourceUsageRule,
  lifecycleEventPrecedence,
  validateRegistryV2,
} from "./registry.js";
import type { LifecycleEvent, RegistryV2Rule } from "./registry.js";
import { compileRulesVers, getCompiledVers } from "./vers/compile.js";
import { versContains } from "./vers.js";

export type { ProductReleaseHistory, ReleaseHistory, ReleaseHistoryLine } from "./release-history.js";

export const LOOKUP_SCHEMA_VERSION = "ebb.lookup.v1" as const;

export class LookupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LookupError";
  }
}

export interface LookupFinding {
  ruleId: string;
  ecosystem: string;
  event: LifecycleEvent;
  severity: Severity;
  title: string;
  summary: string;
  deadline?: string;
  /** UTC day the vendor started the release line, when a rule records it. */
  releaseDate?: string;
  /** True only when a cited vendor source designates the line long-term support. */
  lts?: true;
  replacement?: string;
  affectedVersions: string;
  sources: EvidenceSource[];
}

export interface LookupResult extends ProductReleaseHistory {
  schemaVersion: typeof LOOKUP_SCHEMA_VERSION;
  query: { name: string; version?: string };
  product: { id: string; purl: string; name: string; ecosystems: string[] };
  version?: string;
  status: LifecycleEvent | "supported";
  deadline?: string;
  replacement?: string;
  findings: LookupFinding[];
}

interface LookupData {
  rules: RegistryV2Rule[];
  rulesByIdentity: PurlRuleMap;
  products: ProductRecord[];
  productsByIdentity: PurlProductMap;
}

let loadedLookupData: Promise<LookupData> | undefined;

function loadLookupData(): Promise<LookupData> {
  loadedLookupData ??= (async () => {
    const rules: RegistryV2Rule[] = [];
    for (const ecosystem of BUNDLED_ECOSYSTEMS) {
      const parsedRules = validateRegistryV2(await loadDataFile(`registry/${ecosystem}.json`)).rules;
      compileRulesVers(parsedRules);
      rules.push(...parsedRules);
    }
    // A rule that describes source usage says nothing about the package, so it names no product on its own.
    const products = productsFromRules(rules.filter((rule) => !isSourceUsageRule(rule)));
    return {
      rules,
      rulesByIdentity: buildPurlIndex(rules),
      products,
      productsByIdentity: buildProductPurlIndex(products),
    };
  })();
  return loadedLookupData;
}

function editDistance(left: string, right: string): number {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      current[column] = Math.min(
        required(previous[column], "the row above") + 1,
        required(current[column - 1], "the cell to the left") + 1,
        required(previous[column - 1], "the diagonal cell") + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return required(previous[right.length], "the final distance");
}

function nearestProduct(
  query: string,
  products: readonly ProductRecord[],
): Array<{ product: ProductRecord; distance: number }> {
  return products
    .map((product) => ({
      product,
      distance: Math.min(...[...product.aliases].map((alias) => editDistance(query, alias))),
    }))
    .sort((left, right) => left.distance - right.distance || left.product.id.localeCompare(right.product.id));
}

/** A package URL names one product exactly; `githubactions` is accepted as the `github` type the bundled rules use. */
function resolvePurl(name: string, productsByIdentity: PurlProductMap): ProductRecord {
  let identity: string;
  try {
    // User-typed PURLs may need recommended remediation (e.g. mixed-case qualifier keys).
    const parsed = parsePurl(normalizePurl(name));
    identity = purlIdentity(parsed.type === "githubactions" ? { ...parsed, type: "github" } : parsed);
  } catch {
    throw new LookupError(`Invalid package URL "${name}".`);
  }
  const match = productsByIdentity.get(identity) ?? productsByIdentity.get(genericRuleAlias(identity) ?? identity);
  if (!match) throw new LookupError(`Unknown product "${name}". Ebb has no lifecycle rules for this package URL.`);
  return match;
}

function resolveProduct(name: string, data: LookupData): ProductRecord {
  if (name.toLowerCase().startsWith("pkg:")) return resolvePurl(name, data.productsByIdentity);
  const ranked = rankProductsForName(name, data.products);
  if (ranked.length === 0) {
    const query = productNameQuery(name);
    const suggestions = [
      ...new Set(
        nearestProduct(query === "" ? normalizeProductKey(name) : query, data.products)
          .slice(0, 3)
          .map(({ product }) => product.name),
      ),
    ];
    throw new LookupError(`Unknown product "${name}". Did you mean ${suggestions.map((id) => `"${id}"`).join(", ")}?`);
  }
  return required(ranked[0], "the widest matching product");
}

function versionCandidates(version: string): string[] {
  return /^\d+$/.test(version) ? [version, `${version}.0.0`] : [version];
}

function matchesVersion(rule: RegistryV2Rule, version: string): boolean {
  const compiled = getCompiledVers(rule);
  return versionCandidates(version).some((candidate) => {
    try {
      return versContains(compiled, candidate);
    } catch {
      return false;
    }
  });
}

const deadlineOrder = (left: LookupFinding, right: LookupFinding): number =>
  (left.deadline === undefined ? 1 : 0) - (right.deadline === undefined ? 1 : 0) ||
  (left.deadline ?? "").localeCompare(right.deadline ?? "") ||
  left.ruleId.localeCompare(right.ruleId);

function toFinding(rule: RegistryV2Rule, version?: string): LookupFinding {
  const deadline = version === undefined ? rule.deadline : deadlineForVersion(rule, version);
  return {
    ruleId: rule.id,
    ecosystem: rule.ecosystem,
    event: rule.event,
    severity: rule.severity,
    title: rule.title,
    summary: rule.summary,
    ...(deadline === undefined ? {} : { deadline }),
    ...(rule.releaseDate === undefined ? {} : { releaseDate: rule.releaseDate }),
    ...(rule.lts === true ? { lts: true as const } : {}),
    ...(rule.replacement === undefined ? {} : { replacement: rule.replacement }),
    affectedVersions: rule.vers,
    sources: rule.sources,
  };
}

/**
 * Resolves a product name, and optionally a version, against the bundled rules. Names come from the product's
 * package URL, its id, and a small alias table, so `node 18` and `nodejs 18` reach the same rules. A full package
 * URL such as `pkg:docker/library/node` selects that product exactly. No network.
 */
export async function lookupProduct(name: string, version?: string): Promise<LookupResult> {
  const data = await loadLookupData();
  const product = resolveProduct(name, data);
  const findings = product.rules
    .filter(isComponentRule)
    .filter((rule) => version === undefined || matchesVersion(rule, version))
    .map((rule) => toFinding(rule, version))
    .sort(deadlineOrder);
  const primary = lifecycleEventPrecedence
    .map((event) => findings.find((finding) => finding.event === event))
    .find((finding) => finding !== undefined);
  const dated = findings
    .filter(
      (finding) =>
        finding.deadline !== undefined &&
        (finding.event !== "end-of-active-support" || primary?.event === finding.event),
    )
    .map((finding) => required(finding.deadline, "the finding deadline"));
  return {
    schemaVersion: LOOKUP_SCHEMA_VERSION,
    query: { name, ...(version === undefined ? {} : { version }) },
    product: {
      id: product.id,
      purl: product.purl,
      name: product.name,
      ecosystems: product.ecosystems,
    },
    ...(version === undefined ? {} : { version }),
    status: primary?.event ?? "supported",
    ...(dated.length === 0 ? {} : { deadline: dated.sort()[0] }),
    ...(primary?.replacement === undefined ? {} : { replacement: primary.replacement }),
    findings,
    ...releaseHistoryFor(purlIdentity(product.purl)),
  };
}

/** Plain text: the verdict first, then each rule with its evidence links. */
export function renderLookupText(result: LookupResult): string {
  const lines = [
    `${result.product.name}${result.version === undefined ? "" : ` ${result.version}`} — ${result.status}`,
  ];
  if (result.deadline !== undefined) lines.push(`Ended: ${result.deadline}`);
  if (result.replacement !== undefined) lines.push(`Replacement: ${result.replacement}`);
  if (result.findings.length === 0) lines.push("No lifecycle rule matches this version.");
  for (const finding of result.findings) {
    lines.push(
      `- ${finding.event}${finding.deadline === undefined ? "" : ` ${finding.deadline}`}: ${finding.title} (${finding.severity})`,
    );
    for (const source of finding.sources) lines.push(`  ${source.title}: ${source.url}`);
  }
  lines.push(`Product: ${result.product.purl}`);
  return lines.join("\n");
}
