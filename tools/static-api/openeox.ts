import type { RegistryV2Rule } from "../../src/registry.js";

const CORE_SCHEMA = "https://docs.oasis-open.org/openeox/eox-core/v1.0/schema/core.json";
const DRAFT = "https://docs.oasis-open.org/openeox/eox-core/v1.0/csd01/eox-core-v1.0-csd01.html";

function milestones(rule: RegistryV2Rule) {
  const evidence = rule["x-openeox"];
  const sourceUrls = rule.sources.map(({ url }) => url);
  const nodeSchedule =
    rule.purl === "pkg:github/nodejs/node" &&
    sourceUrls.some(
      (url) =>
        url === "https://nodejs.org/en/about/eol" ||
        url === "https://raw.githubusercontent.com/nodejs/Release/main/schedule.json" ||
        url === "https://github.com/nodejs/Release/blob/main/schedule.json",
    );
  const php =
    rule.purl === "pkg:generic/php" &&
    sourceUrls.some(
      (url) =>
        url === "https://www.php.net/eol.php" ||
        url === "https://www.php.net/releases/branches.php" ||
        url === "https://www.php.net/supported-versions.php",
    );
  const laravel =
    rule.purl === "pkg:composer/laravel/framework" &&
    sourceUrls.some(
      (url) =>
        url === "https://laravel.com/docs/releases#support-policy" ||
        url === "https://laravel.com/docs/13.x/releases#support-policy",
    );
  switch (rule.event) {
    case "end-of-life":
    case "scheduled-end-of-life":
      return {
        life: nodeSchedule || php || evidence?.vendorSupportEnd === true,
        security: nodeSchedule || php || laravel || evidence?.securitySupportEnd === true,
      };
    case "end-of-support":
    case "end-of-active-support":
      return {
        life: false,
        security: (rule.event === "end-of-support" && laravel) || evidence?.securitySupportEnd === true,
      };
    case "end-of-extended-support":
      return { life: evidence?.vendorSupportEnd === true, security: evidence?.securitySupportEnd === true };
  }
  return undefined;
}

/** Experimental Ebb envelope with OpenEoX Core 1.0 CSD01 records scoped by VERS. */
export function exportOpenEoX(identifier: string, rules: readonly RegistryV2Rule[]) {
  const ranges = new Map<string, { life: Set<string>; security: Set<string>; reviewedAt: string }>();
  for (const rule of rules) {
    if (!rule.deadline || rule.confidence === "tentative" || rule.usage?.some(({ kind }) => kind === "symbol"))
      continue;
    const mapped = milestones(rule);
    if (!mapped?.life && !mapped?.security) continue;
    const range = ranges.get(rule.vers) ?? { life: new Set<string>(), security: new Set<string>(), reviewedAt: "" };
    if (mapped.life) range.life.add(rule.deadline);
    if (mapped.security) range.security.add(rule.deadline);
    if (rule.provenance.reviewedAt > range.reviewedAt) range.reviewedAt = rule.provenance.reviewedAt;
    ranges.set(rule.vers, range);
  }

  const records = [...ranges.keys()].sort().flatMap((vers) => {
    const { life, security, reviewedAt } = ranges.get(vers)!;
    const endOfLife = life.size === 1 ? life.values().next().value : undefined;
    const endOfSecurity = security.size === 1 ? security.values().next().value : undefined;
    if ((!endOfLife && !endOfSecurity) || (endOfLife && endOfSecurity && endOfSecurity > endOfLife)) return [];
    return [
      {
        vers,
        core: {
          $schema: CORE_SCHEMA,
          end_of_life: endOfLife ? `${endOfLife}T00:00:00Z` : "tba",
          end_of_security_support: endOfSecurity ? `${endOfSecurity}T00:00:00Z` : "tba",
          last_updated: `${reviewedAt}T00:00:00Z`,
        },
      },
    ];
  });
  if (!records.length) return undefined;
  return {
    experimental: true,
    specification: { version: "1.0 CSD01", date: "2026-07-13", url: DRAFT },
    identifier,
    records,
  };
}
