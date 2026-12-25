import { EbbError } from "../errors.js";
import { check } from "../check.js";
import { endOfLifeMonthFromRule, resolveCandidateRules } from "../check-core.js";
import { resolveCpe } from "../cpe.js";
import type { EbbInstance } from "../create.js";
import type { UnmaintainedEvidence } from "../data-update/unmaintained.js";
import type { ReplacementItem } from "../domain.js";
import { PurlError, normalizePurl, parsePurl } from "../purl.js";
import type { LifecycleEvent } from "../registry.js";
import { VersError } from "../vers.js";

export type JsonRecord = Record<string, unknown>;

export type SbomLifecycle = Pick<EbbInstance, "check" | "rulesFor">;

export function spdxHasType(node: JsonRecord, type: string): boolean {
  return Array.isArray(node.type) ? node.type.includes(type) : node.type === type;
}

export interface SbomSummary {
  checked: number;
  enriched: number;
  notIdentified: string[];
}

const ruleUrlPrefix = "https://velella.sh/ebb/api/v1/rules/";
const commentPrefix = "Ebb lifecycle: ";
const ownershipSeparator = "; Ebb fields: ";

export const profilePrefix = "ebb:lifecycle:";
export const unmaintainedProfile = `${profilePrefix}unmaintained`;

export interface Evidence {
  ruleId: string;
  event: LifecycleEvent;
  url: string;
  evidenceUrls: string[];
  date?: string;
  replacement?: { text?: string; targets?: ReplacementItem[] };
}

export function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function records(value: unknown, name: string): JsonRecord[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(isRecord))
    throw new EbbError("data-unavailable", `Invalid SBOM ${name}: expected objects.`);
  return value;
}

export function isEbbReference(url: unknown, comment: unknown): boolean {
  return (
    typeof url === "string" &&
    url.startsWith(ruleUrlPrefix) &&
    typeof comment === "string" &&
    comment.startsWith(commentPrefix)
  );
}

export function previousValue(reference: JsonRecord, key: string): string | undefined {
  const comment = reference.comment;
  if (typeof comment !== "string") return undefined;
  const fields = comment.split(ownershipSeparator)[1]?.split(";")[0];
  const prefix = `${key}=`;
  return fields
    ?.split(",")
    .find((field) => field.startsWith(prefix))
    ?.slice(prefix.length);
}

export function evidenceComment(evidence: Evidence, added: string[] = []): string {
  const when = evidence.date ? ` (${evidence.date})` : "";
  const ownership = added.length ? `${ownershipSeparator}${added.join(",")}` : "";
  return `${commentPrefix}${evidence.event}${when}${ownership}`;
}

export interface SbomRelease {
  canonical: string;
  release: string;
}

/** Canonical Package URL and release for a component whose identity is usable, or `undefined`. */
export function releaseOf(purl: unknown, version: unknown): SbomRelease | undefined {
  if (typeof purl !== "string" || !purl.startsWith("pkg:")) return undefined;
  try {
    const canonical = normalizePurl(purl);
    const parsed = parsePurl(canonical);
    const declared = typeof version === "string" && version ? version : undefined;
    const release = declared ?? parsed.version;
    if (release && (!declared || !parsed.version || declared === parsed.version)) return { canonical, release };
  } catch (err) {
    if (!(err instanceof PurlError || err instanceof VersError)) throw err;
  }
  return undefined;
}

export function enrichmentRelease(purl: unknown, version: unknown, cpes: readonly unknown[]): SbomRelease | undefined {
  if (purl !== undefined) return releaseOf(purl, version);
  const declared = typeof version === "string" && version ? version : undefined;
  let canonical: string | undefined;
  let release = declared;
  for (const cpe of cpes) {
    if (typeof cpe !== "string") continue;
    const resolved = resolveCpe(cpe);
    if (!resolved.purl) continue;
    if (canonical && canonical !== resolved.purl) return undefined;
    if (release && resolved.version && release !== resolved.version) return undefined;
    canonical = resolved.purl;
    release ??= resolved.version;
  }
  return canonical && release ? { canonical, release } : undefined;
}

export function evidenceFor(
  component: JsonRecord,
  identity: SbomRelease | undefined,
  summary: SbomSummary,
  ebb: SbomLifecycle | undefined,
): { evidence: Evidence[]; unmaintained: UnmaintainedEvidence[] } {
  if (identity) {
    const { canonical, release } = identity;
    try {
      const { matches, unmaintainedEvidence = [] } = ebb ? ebb.check(canonical, release) : check(canonical, release);
      const rules = ebb ? ebb.rulesFor(canonical) : resolveCandidateRules(canonical);
      const raw = new Map(rules.map((rule) => [rule.id, rule]));
      const evidence = matches.flatMap((match): Evidence[] => {
        const rule = raw.get(match.ruleId);
        if (!rule) return [];
        const date =
          (rule.confidence ?? match.confidence) === "confirmed" &&
          match.datePrecision !== "month" &&
          (!ebb || endOfLifeMonthFromRule(rule) === undefined)
            ? match.date
            : null;
        return [
          {
            ruleId: match.ruleId,
            event: rule.event,
            url: `${ruleUrlPrefix}${encodeURIComponent(match.ruleId)}.json`,
            evidenceUrls: [...new Set(match.sources.map((source) => source.url))],
            ...(date ? { date } : {}),
            ...(match.replacement || match.replacements
              ? {
                  replacement: {
                    ...(match.replacement ? { text: match.replacement } : {}),
                    ...(match.replacements ? { targets: match.replacements } : {}),
                  },
                }
              : {}),
          },
        ];
      });
      summary.checked++;
      if (evidence.length) summary.enriched++;
      return { evidence, unmaintained: unmaintainedEvidence };
    } catch (err) {
      if (!(err instanceof PurlError || err instanceof VersError)) throw err;
    }
  }
  const name = component.name;
  summary.notIdentified.push(typeof name === "string" ? name : "(unnamed component)");
  return { evidence: [], unmaintained: [] };
}

export function isSupportDeadline(evidence: Evidence): boolean {
  return ["end-of-life", "scheduled-end-of-life", "end-of-support"].includes(evidence.event);
}
