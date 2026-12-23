/**
 * `replacementFor(purl, version)`: the suggested replacement for a matched component version.
 */

import { check, resolveCandidateRules, type CheckMatch } from "./check-core.js";
import type { RelocatedReplacement, ReplacementItem } from "./domain.js";
import { formatPurl, normalizePurl, parsePurl } from "./purl.js";
import type { RegistryV2Rule } from "./registry.js";
import { followRelocations, type RelocationStep } from "./relocation.js";

const NPM_PACKAGE_PATTERN = /^(?:@[a-z0-9-~][a-z0-9._~-]*\/)?[a-z0-9-~][a-z0-9._~-]*(?:@[A-Za-z0-9._+-]+)?$/;
const PYPI_PACKAGE_PATTERN = /^(?=.*[a-z])[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MAVEN_COORDINATE_PATTERN = /^([A-Za-z0-9._-]+):([A-Za-z0-9._-]+)(?::([A-Za-z0-9._+-]+))?$/;
const NUGET_PACKAGE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const GOLANG_MODULE_PATTERN = /^[a-z0-9.-]+\.[a-z]{2,}(?:\/[A-Za-z0-9._~-]+)+$/;
const COMPOSER_PACKAGE_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*\/[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
const CARGO_CRATE_PATTERN = /^[a-z][a-z0-9_-]*$/;
const UNDERSCORE_LOWERCASE_PACKAGE_PATTERN = /^[a-z][a-z0-9_]*$/;
const GEM_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

function buildPackagePurl(componentType: string | undefined, value: string): string | null {
  if (!componentType || /\s/.test(value) || value.includes("://") || value.includes("(") || value.includes(")")) {
    return null;
  }

  switch (componentType) {
    case "npm":
      return NPM_PACKAGE_PATTERN.test(value) ? `pkg:npm/${value}` : null;
    case "pypi":
      return PYPI_PACKAGE_PATTERN.test(value) && !/\.[A-Z]/.test(value) ? `pkg:pypi/${value}` : null;
    case "maven": {
      const match = MAVEN_COORDINATE_PATTERN.exec(value);
      if (!match) return null;
      const [, group, artifact, version] = match;
      return `pkg:maven/${group}/${artifact}${version ? `@${version}` : ""}`;
    }
    case "nuget":
      return NUGET_PACKAGE_PATTERN.test(value) ? `pkg:nuget/${value}` : null;
    case "golang":
      return GOLANG_MODULE_PATTERN.test(value) ? `pkg:golang/${value}` : null;
    case "composer":
      return COMPOSER_PACKAGE_PATTERN.test(value) ? `pkg:composer/${value}` : null;
    case "cargo":
      return CARGO_CRATE_PATTERN.test(value) ? `pkg:cargo/${value}` : null;
    case "hex":
    case "pub":
      return UNDERSCORE_LOWERCASE_PACKAGE_PATTERN.test(value) ? `pkg:${componentType}/${value}` : null;
    case "gem":
      return GEM_NAME_PATTERN.test(value) ? `pkg:gem/${value}` : null;
    default:
      return null;
  }
}

function validateAndNormalizePurl(rawPurl: string): string {
  const normalized = normalizePurl(rawPurl);
  parsePurl(normalized);
  return normalized;
}

function resolveComponentType(purlOrName: string, ruleId: string): string | undefined {
  if (purlOrName.trim().toLowerCase().startsWith("pkg:")) {
    return parsePurl(normalizePurl(purlOrName)).type;
  }
  const matchedRule = resolveCandidateRules(purlOrName).find((candidate) => candidate.id === ruleId);
  return matchedRule ? parsePurl(matchedRule.purl).type : undefined;
}

export function formatReplacement(purlOrName: string, ruleId: string, rawReplacement: string): string | null {
  const trimmed = rawReplacement.trim();
  if (trimmed === "") return null;
  if (trimmed.toLowerCase().startsWith("pkg:")) {
    return validateAndNormalizePurl(trimmed);
  }
  const componentType = resolveComponentType(purlOrName, ruleId);
  const candidatePurl = buildPackagePurl(componentType, trimmed);
  if (candidatePurl !== null) {
    return validateAndNormalizePurl(candidatePurl);
  }
  return trimmed;
}

/** Evidence that the vendor provides no successor for a matched rule. */
export type NoSuccessor = NonNullable<RegistryV2Rule["noSuccessor"]>;

/** Guidance and structured evidence for a matched component version. */
export interface ReplacementDetails {
  /** The original replacement guidance, if the rule provides any. */
  replacement: string | null;
  /** Structured candidates, in the order the rule records them. */
  replacements: ReplacementItem[];
  /** A documented absence, when there is no structured candidate. */
  noSuccessor?: NoSuccessor;
}

/** Returns guidance, structured candidates, and the vendor's documented absence when requested. */
export function replacementFor(purl: string, version: string, options: { details: true }): ReplacementDetails;
/**
 * Returns the replacement named by the highest-precedence matching lifecycle rule for
 * `purl` at `version`, or `null` when no matching rule provides a replacement.
 * Never returns an empty string and never throws for missing replacements.
 * When a rule names a replacement package or PURL, returns its canonical normalised PURL
 * validated via `src/purl.ts`. Non-package replacement guidance strings are preserved as-is.
 * Delegates rule resolution, ordering, and version matching to {@link check}.
 */
export function replacementFor(purl: string, version: string): string | null;
export function replacementFor(
  purl: string,
  version: string,
  options?: { details: true },
): string | null | ReplacementDetails {
  const { matches } = check(purl, version);
  const match = matches.find((entry) => entry.replacement !== null && entry.replacement.trim() !== "");
  const replacement = match?.replacement ? formatReplacement(purl, match.ruleId, match.replacement) : null;
  if (!options?.details) return replacement;
  const replacements = structuredCandidates(matches);
  if (matches.length === 0 || replacements.length > 0) return { replacement, replacements };

  const candidates = resolveCandidateRules(purl);
  for (const { ruleId } of matches) {
    const noSuccessor = candidates.find(({ id }) => id === ruleId)?.noSuccessor;
    if (noSuccessor) return { replacement, replacements, noSuccessor: { ...noSuccessor } };
  }
  return { replacement, replacements };
}

function structuredCandidates(matches: readonly CheckMatch[]): ReplacementItem[] {
  return [...(matches.find((entry) => entry.replacements?.length)?.replacements ?? [])];
}

/** The relocation rule that wins for a version, read as one hop. */
function relocationStep(purl: string, version: string): RelocationStep | "missing-pom" | undefined {
  const match = check(purl, version).matches.find((entry) => entry.replacements?.length);
  if (!match?.ruleId.startsWith("java.maven.") || !match.ruleId.endsWith(".relocated")) return undefined;
  const item = match.replacements![0]!;
  const pom = match.sources.find(({ url }) => url.endsWith(".pom"))?.url;
  if (!pom) return "missing-pom";
  // A target range is only recorded when the POM pins another version; otherwise the version is kept.
  return { item, pom, version: /^vers:maven\/([^|<>=!*]+)$/.exec(item.vers ?? "")?.[1] ?? version };
}

/**
 * Returns the structured replacement items named by the highest-precedence
 * matching lifecycle rule for `purl` at `version`, or an empty array when no matching
 * rule provides structured replacements.
 * A Maven relocation is followed to its last evidenced target, which carries the path in `relocation`.
 * Delegates rule resolution, ordering, and version matching to {@link check}.
 */
export function replacementsFor(purl: string, version: string): RelocatedReplacement[] {
  const items = structuredCandidates(check(purl, version).matches);
  if (!items.length || !purl.startsWith("pkg:maven/")) return items;
  const { qualifiers, version: _queried, ...query } = parsePurl(normalizePurl(purl));
  const { item, path } = followRelocations({ purl: formatPurl(query), version }, relocationStep);
  if (!item) return items;
  // A relocation moves the whole POM, so the classifier and type of the query still apply to the target.
  const target = qualifiers ? formatPurl({ ...parsePurl(item.purl), qualifiers }) : item.purl;
  return [{ ...item, purl: target, relocation: path }];
}
