import { EbbError } from "./errors.js";
import { normalizePurl, parsePurl, purlIdentity, supportContextQualifiers } from "./purl.js";
import { parseVersLenient, versContains } from "./vers.js";

/** Names of the independent coverage layers reported by support context. */
export const SUPPORT_CONTEXT_LAYERS = ["upstream", "distribution", "managed-service", "commercial"] as const;
/** One independent support coverage layer. */
export type SupportContextLayer = (typeof SUPPORT_CONTEXT_LAYERS)[number];

/** Coverage statuses reported for a support layer. */
export const SUPPORT_CONTEXT_STATUSES = ["supported", "unsupported", "end-of-life", "not-covered", "unknown"] as const;
/** One support layer status. */
export type SupportContextStatus = (typeof SUPPORT_CONTEXT_STATUSES)[number];

/** Subscription state supplied by the caller for paid support layers. */
export type SupportContextEntitlement = "active" | "inactive" | "unknown";

/** Deployment and subscription context requested for one component build. */
export interface SupportContext {
  /** Distribution name, such as `ubuntu`. */
  distribution?: string;
  /** Distribution release, such as `22.04`. */
  release?: string;
  /** Release stream, such as `server`. */
  stream?: string;
  /** Support provider, such as `ubuntu-pro`. */
  provider?: string;
  /** Support plan, such as `esm-infra`. */
  plan?: string;
  /** Installed package build identifier. */
  build?: string;
  /** Distribution repository, such as `ubuntu-security`. */
  repository?: string;
  /** Machine architecture, such as `amd64`. */
  architecture?: string;
  /** Subscription entitlement state; omitted is treated as `unknown`. */
  entitlement?: SupportContextEntitlement;
}

/** Normalized deployment context; entitlement is always present. */
export interface NormalizedSupportContext {
  /** Distribution name, when supplied. */
  distribution?: string;
  /** Distribution release, when supplied. */
  release?: string;
  /** Release stream, when supplied. */
  stream?: string;
  /** Support provider, when supplied. */
  provider?: string;
  /** Support plan, when supplied. */
  plan?: string;
  /** Installed package build identifier, when supplied. */
  build?: string;
  /** Distribution repository, when supplied. */
  repository?: string;
  /** Machine architecture, when supplied. */
  architecture?: string;
  /** Subscription entitlement state. */
  entitlement: SupportContextEntitlement;
}

/** Source-linked evidence cited by a support claim or fix. */
export interface SupportContextSource {
  /** Page or record title. */
  title: string;
  /** Authoritative https URL. */
  url: string;
  /** UTC day the source was accessed. */
  accessedAt: string;
  /** Archived copy of the source, when available. */
  archiveUrl?: string;
  /** UTC day the source was archived. */
  archivedAt?: string;
  /** JSON pointer to the cited row or record. */
  pointer?: string;
}

export interface SupportContextScope {
  distribution?: string;
  release?: string;
  stream?: string;
  provider?: string;
  plan?: string;
  build?: string;
  repository?: string;
  architecture?: string;
}

export interface SupportContextAdvisory {
  id: string;
  url: string;
}

export interface SupportContextClaim {
  id: string;
  layer: SupportContextLayer;
  purl: string;
  vers: string;
  status: "supported" | "unsupported" | "end-of-life";
  scope?: SupportContextScope;
  requiresEntitlement?: boolean;
  effectiveFrom?: string;
  effectiveTo?: string;
  /** Day the publisher withdrew the claim. It then applies only to an earlier `asOf`. */
  withdrawnOn?: string;
  conditions?: string[];
  sources: SupportContextSource[];
}

export interface SupportContextFix {
  id: string;
  layer: Exclude<SupportContextLayer, "upstream">;
  purl: string;
  vers: string;
  build: string;
  advisory: SupportContextAdvisory;
  scope?: SupportContextScope;
  conditions?: string[];
  sources: SupportContextSource[];
}

export interface SupportContextData {
  claims: SupportContextClaim[];
  fixes?: SupportContextFix[];
}

/** Identity of the data snapshot used to resolve support claims. */
export interface SupportContextSnapshot {
  /** Data source kind, such as bundled or a verified bundle. */
  source: string;
  /** Bundle or package version, when available. */
  version: string | null;
  /** Verified content digest, when available. */
  contentDigest: string | null;
}

/** Exact-build downstream fix attached to a support layer. */
export interface SupportContextFixReport {
  /** Fix record id. */
  id: string;
  /** Layer the fix belongs to. */
  layer: Exclude<SupportContextLayer, "upstream">;
  /** Exact package build the fix applies to. */
  build: string;
  /** Advisory linked to the fix. */
  advisory: SupportContextAdvisory;
  /** Human-readable conditions for the fix. */
  conditions: string[];
  /** Source-linked evidence for the fix. */
  sources: SupportContextSource[];
}

/** One independent coverage layer in a support-context report. */
export interface SupportContextLayerReport {
  /** Coverage layer name. */
  layer: SupportContextLayer;
  /** Coverage outcome for the requested context. */
  status: SupportContextStatus;
  /** Human-readable conditions for the outcome. */
  conditions: string[];
  /** Source-linked evidence supporting the outcome. */
  sources: SupportContextSource[];
  /** Matching claim and fix identifiers. */
  claims: string[];
  /** Exact-build downstream fixes attached to this layer, when any match. */
  fixes?: SupportContextFixReport[];
}

/** Offline support-context report attached to a check result. */
export interface SupportContextReport {
  /** Wire identifier of the support-context profile. */
  schemaVersion: "ebb.support-context.v1";
  /** Query fields and normalized deployment context. */
  query: {
    /** Canonical versionless package URL. */
    purl: string;
    /** Checked component version. */
    version: string;
    /** Explicit UTC reference day, or null. */
    asOf: string | null;
    /** Normalized deployment context. */
    context: NormalizedSupportContext;
  };
  /** Identity of the data snapshot used to resolve claims. */
  snapshot: SupportContextSnapshot;
  /** Independent layer outcomes. */
  layers: SupportContextLayerReport[];
}

const CONTEXT_KEYS = [
  "distribution",
  "release",
  "stream",
  "provider",
  "plan",
  "build",
  "repository",
  "architecture",
] as const;
type ContextKey = (typeof CONTEXT_KEYS)[number];

const SCOPED_KEYS: readonly ContextKey[] = CONTEXT_KEYS;
const SNAPSHOT_KEYS = [
  "distribution",
  "release",
  "stream",
  "provider",
  "plan",
  "build",
  "repository",
  "architecture",
] as const;
const RAW_VERSION_SCHEMES: ReadonlySet<string> = new Set(["pypi", "deb", "rpm", "apk", "lexicographic"]);
function invalid(message: string): never {
  throw new EbbError("invalid-purl", message);
}

function normalizedValue(key: string, raw: unknown, source: "context" | "qualifier"): string {
  if (typeof raw !== "string") invalid(`Support context ${key} from ${source} must be a string.`);
  const value = raw.trim().toLowerCase();
  if (!value) invalid(`Support context ${key} from ${source} must not be empty.`);
  return value;
}

function normalizeEntitlement(raw: unknown): SupportContextEntitlement {
  if (raw === undefined) return "unknown";
  if (typeof raw !== "string") invalid("Support context entitlement must be active, inactive or unknown.");
  const value = raw.trim().toLowerCase();
  if (value === "active" || value === "inactive" || value === "unknown") return value;
  invalid(`Support context entitlement "${raw}" must be active, inactive or unknown.`);
}

/**
 * Merge explicit context with support qualifiers on the PURL. Conflicting values are rejected.
 * @internal
 */
export function normalizeSupportContext(
  purlOrName: string,
  explicit?: SupportContext,
): { requested: boolean; context: NormalizedSupportContext } {
  if (explicit !== undefined && (typeof explicit !== "object" || explicit === null || Array.isArray(explicit))) {
    invalid("CheckOptions.context must be an object.");
  }
  const normalized: { [K in keyof NormalizedSupportContext]?: NormalizedSupportContext[K] } = {};
  let qualifiers: Record<string, string> | undefined;
  if (purlOrName.toLowerCase().startsWith("pkg:")) {
    const parsed = parsePurl(normalizePurl(purlOrName));
    // PURLs come from other tools: a qualifier that cannot be read as context is ignored, not an error.
    const usable = Object.entries(supportContextQualifiers(parsed) ?? {}).filter(([key, value]) =>
      key === "entitlement" ? /^\s*(active|inactive|unknown)\s*$/iu.test(value) : value.trim() !== "",
    );
    if (usable.length > 0) qualifiers = Object.fromEntries(usable);
  }
  for (const key of SNAPSHOT_KEYS) {
    const fromContext =
      explicit && explicit[key] !== undefined ? normalizedValue(key, explicit[key], "context") : undefined;
    const fromPurl =
      qualifiers && qualifiers[key] !== undefined ? normalizedValue(key, qualifiers[key], "qualifier") : undefined;
    if (fromContext !== undefined && fromPurl !== undefined && fromContext !== fromPurl) {
      invalid(
        `Conflicting support context for "${key}": PURL qualifier "${fromPurl}" differs from explicit "${fromContext}".`,
      );
    }
    const chosen = fromContext ?? fromPurl;
    if (chosen !== undefined) normalized[key] = chosen;
  }
  if (explicit) {
    for (const key of Object.keys(explicit)) {
      if (![...CONTEXT_KEYS, "entitlement"].includes(key)) invalid(`Unknown support context field "${key}".`);
    }
  }
  const fromContextEntitlement = explicit?.entitlement;
  const fromPurlEntitlement = qualifiers?.entitlement;
  const entitlement = normalizeEntitlement(fromContextEntitlement);
  if (fromPurlEntitlement !== undefined) {
    const normalizedPurlEntitlement = normalizeEntitlement(fromPurlEntitlement);
    if (fromContextEntitlement !== undefined && entitlement !== normalizedPurlEntitlement) {
      invalid(
        `Conflicting support context for "entitlement": PURL qualifier "${normalizedPurlEntitlement}" differs from explicit "${entitlement}".`,
      );
    }
    if (fromContextEntitlement === undefined) normalized.entitlement = normalizedPurlEntitlement;
  }
  normalized.entitlement ??= entitlement;
  const requested = explicit !== undefined || qualifiers !== undefined;
  return { requested, context: normalized as NormalizedSupportContext };
}

function claimIdentity(claimPurl: string): string | undefined {
  try {
    return purlIdentity(parsePurl(normalizePurl(claimPurl)));
  } catch {
    return undefined;
  }
}

function versionMatches(vers: string, version: string, normalizedVersion: string): boolean {
  try {
    const range = parseVersLenient(vers);
    return versContains(range, RAW_VERSION_SCHEMES.has(range.scheme) ? version : normalizedVersion);
  } catch {
    return false;
  }
}

function scopeMatches(scope: SupportContextScope | undefined, context: NormalizedSupportContext): boolean {
  if (!scope) return true;
  for (const key of SCOPED_KEYS) {
    const value = scope[key];
    if (value !== undefined && value.trim().toLowerCase() !== context[key]) return false;
  }
  return true;
}

function dateMatches(
  claim: { effectiveFrom?: string; effectiveTo?: string; withdrawnOn?: string },
  asOf: string | undefined,
): boolean {
  if (claim.withdrawnOn !== undefined && (asOf === undefined || asOf >= claim.withdrawnOn)) return false;
  if (asOf === undefined) return true;
  if (claim.effectiveFrom !== undefined && asOf < claim.effectiveFrom) return false;
  if (claim.effectiveTo !== undefined && asOf > claim.effectiveTo) return false;
  return true;
}

function uniqueSources(sources: readonly SupportContextSource[]): SupportContextSource[] {
  const result: SupportContextSource[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const key = [
      source.title,
      source.url,
      source.accessedAt,
      source.archiveUrl ?? "",
      source.archivedAt ?? "",
      source.pointer ?? "",
    ].join("\u0000");
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      title: source.title,
      url: source.url,
      accessedAt: source.accessedAt,
      ...(source.archiveUrl !== undefined ? { archiveUrl: source.archiveUrl } : {}),
      ...(source.archivedAt !== undefined ? { archivedAt: source.archivedAt } : {}),
      ...(source.pointer !== undefined ? { pointer: source.pointer } : {}),
    });
  }
  return result;
}

const STATUS_PRECEDENCE: readonly SupportContextClaim["status"][] = ["end-of-life", "unsupported", "supported"];

function pickStatus(claims: readonly SupportContextClaim[]): SupportContextClaim["status"] {
  return STATUS_PRECEDENCE.find((status) => claims.some((claim) => claim.status === status)) ?? "supported";
}

function layerReport(
  layer: SupportContextLayer,
  context: NormalizedSupportContext,
  identity: string,
  version: string,
  normalizedVersion: string,
  asOf: string | undefined,
  claims: readonly SupportContextClaim[],
  fixes: readonly SupportContextFix[],
): SupportContextLayerReport {
  const matching = claims
    .filter(
      (claim) =>
        claim.layer === layer &&
        claimIdentity(claim.purl) === identity &&
        versionMatches(claim.vers, version, normalizedVersion) &&
        scopeMatches(claim.scope, context) &&
        dateMatches(claim, asOf),
    )
    .sort((left, right) => left.id.localeCompare(right.id));
  const free = matching.filter((claim) => !claim.requiresEntitlement);
  const entitled = matching.filter(
    (claim) => claim.requiresEntitlement === true || layer === "managed-service" || layer === "commercial",
  );
  const matchedFixes = fixes
    .filter(
      (fix) =>
        fix.layer === layer &&
        claimIdentity(fix.purl) === identity &&
        versionMatches(fix.vers, version, normalizedVersion) &&
        context.build === fix.build.trim().toLowerCase() &&
        scopeMatches(fix.scope, context),
    )
    .sort((left, right) => left.id.localeCompare(right.id));
  const fixReports: SupportContextFixReport[] = matchedFixes.map((fix) => ({
    id: fix.id,
    layer: fix.layer,
    build: fix.build,
    advisory: { id: fix.advisory.id, url: fix.advisory.url },
    conditions: fix.conditions ? [...fix.conditions] : [],
    sources: uniqueSources(fix.sources),
  }));

  let status: SupportContextStatus;
  let activeClaims: readonly SupportContextClaim[];
  const extraConditions: string[] = [];
  if (free.length > 0) {
    status = pickStatus(free);
    activeClaims = free;
  } else if (entitled.length > 0) {
    if (context.entitlement === "active") {
      status = pickStatus(entitled);
      activeClaims = entitled;
    } else {
      activeClaims = entitled;
      if (context.entitlement === "inactive") {
        status = "not-covered";
        extraConditions.push("Entitlement is inactive; paid support coverage is not active.");
      } else {
        status = "unknown";
        extraConditions.push("Entitlement is unknown; paid support coverage was not activated.");
      }
    }
  } else {
    status = "unknown";
    activeClaims = [];
  }

  const conditions = [...new Set([...activeClaims.flatMap((claim) => claim.conditions ?? []), ...extraConditions])];
  const sources = uniqueSources([
    ...activeClaims.flatMap((claim) => claim.sources),
    ...matchedFixes.flatMap((fix) => fix.sources),
  ]);
  return {
    layer,
    status,
    conditions,
    sources,
    claims: [...new Set([...matching.map((claim) => claim.id), ...matchedFixes.map((fix) => fix.id)])],
    ...(fixReports.length > 0 ? { fixes: fixReports } : {}),
  };
}

export interface ResolveSupportContextInput {
  purl: string;
  version: string;
  normalizedVersion: string;
  asOf?: string;
  context: NormalizedSupportContext;
  snapshot: SupportContextSnapshot;
  snapshotKey?: string;
  claims: readonly SupportContextClaim[];
  fixes?: readonly SupportContextFix[] | undefined;
}

const supportContextCache = new Map<string, SupportContextReport>();

/** @internal */
export function supportContextCacheKey(input: ResolveSupportContextInput): string {
  return JSON.stringify([
    input.snapshotKey ?? `${input.snapshot.source}|${input.snapshot.version}|${input.snapshot.contentDigest}`,
    input.purl,
    input.version,
    input.asOf ?? null,
    input.context,
  ]);
}

/** @internal */
export function clearSupportContextCache(): void {
  supportContextCache.clear();
}

/** Resolve upstream, distribution, managed-service and commercial layers offline. */
export function resolveSupportContext(input: ResolveSupportContextInput): SupportContextReport {
  const key = supportContextCacheKey(input);
  const cached = supportContextCache.get(key);
  // Callers get their own copy, so editing a result cannot change later answers.
  if (cached) return structuredClone(cached);
  const report: SupportContextReport = {
    schemaVersion: "ebb.support-context.v1",
    query: {
      purl: input.purl,
      version: input.version,
      asOf: input.asOf ?? null,
      context: input.context,
    },
    snapshot: input.snapshot,
    layers: SUPPORT_CONTEXT_LAYERS.map((layer) =>
      layerReport(
        layer,
        input.context,
        input.purl,
        input.version,
        input.normalizedVersion,
        input.asOf,
        input.claims,
        input.fixes ?? [],
      ),
    ),
  };
  if (supportContextCache.size >= 512) supportContextCache.clear();
  supportContextCache.set(key, report);
  return structuredClone(report);
}
