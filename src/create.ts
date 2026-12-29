import { checkLineState } from "./line-states.js";
import { judgeStatement, loadedSupportStatements, type SupportStatement } from "./support-statement.js";
import { unpatchedAfterEol } from "./data-update/unpatched.js";
import { checkRuntimeSupport, loadedRuntimeSupport, type RuntimeSupport } from "./data-update/runtime-support.js";
/**
 * `createEbb({ ecosystems })`: factory to create a scoped Ebb instance
 * with rules for specific ecosystems only.
 *
 * @module
 */

import {
  beforeOldestFinishedLine,
  type CheckMatch,
  type CheckOptions,
  checkReferenceDay,
  type CheckResult,
  type CheckStatus,
  type VersionlessCheckResult,
  checkWithoutVersion,
  normalizeVersionInput,
  orderMatches,
  resolveVersionForCheck,
  ruleMatchesVersion,
  versionForCheck,
} from "./check-core.js";
import { type CheckAllItem, type CheckAllResult, checkAllWith } from "./check-all-core.js";
import { formatReplacement } from "./replacement-core.js";
import { daysLeft as daysUntil, RESULT_SCHEMA_VERSION } from "./result.js";
import { loadEcosystemSync, loadSupportContextData } from "./data/load.js";
import {
  normalizeSupportContext,
  resolveSupportContext,
  type SupportContextClaim,
  type SupportContextData,
  type SupportContextFix,
  type SupportContextReport,
} from "./support-context.js";
import { productsFromRules, rankProductsForName, type ProductRecord } from "./product-name.js";
import { registeredRuleAlias } from "./purl-alias.js";
import { isCpeInput, resolveCpe } from "./cpe.js";
import { normalizePurl, parsePurl, purlIdentity } from "./purl.js";
import {
  deadlineForVersion,
  isComponentRule,
  lifecycleEventPrecedence,
  type LifecycleEvent,
  type RegistryV2,
  type RegistryV2Rule,
} from "./registry.js";
import { confidenceOf } from "./confidence.js";
import type { Rule, RulesForOptions } from "./rules-for-core.js";
import {
  checkUnmaintained,
  loadedUnmaintained,
  type UnmaintainedEvidence,
  type UnmaintainedPackage,
} from "./data-update/unmaintained.js";
import { compileRulesVers } from "./vers/compile.js";

/** Preloaded ecosystem data accepted by createEbb. */
export interface EcosystemDataInput {
  /** Ecosystem name used to report the loaded data, when supplied. */
  ecosystem?: string;
  /** Lifecycle rules available in this ecosystem. */
  rules: readonly RegistryV2Rule[];
  /** Full registry document, when available alongside the rules. */
  data?: RegistryV2;
}

/** An ecosystem name, preloaded ecosystem module, or array of lifecycle rules. */
export type EcosystemInput = string | EcosystemDataInput | readonly RegistryV2Rule[];

/** Configuration for building an offline lifecycle client. */
export interface CreateEbbOptions {
  /**
   * The ecosystems to load.
   * Can be ecosystem name strings (e.g. `["npm", "python"]`),
   * or imported ecosystem data modules (e.g. `[npmData]`),
   * or raw rule arrays.
   */
  ecosystems: readonly EcosystemInput[];
  /** Default clock date `YYYY-MM-DD` for daysLeft countdowns. */
  asOf?: string;
}

/** Offline query methods scoped to the ecosystems supplied to createEbb. */
export interface EbbInstance {
  /** The ecosystems loaded in this instance. */
  readonly loadedEcosystems: readonly string[];
  /** Judges a package at `version` against this instance's rules. */
  check(purlOrName: string, version: string, options?: CheckOptions): CheckResult;
  /**
   * Judges a package using a positional UTC reference day.
   * @deprecated Use `check(purlOrName, version, { asOf })` instead.
   */
  check(purlOrName: string, version: string, asOf?: string): CheckResult;
  /** Uses the PURL's version if present, or checks rules that cover every version. */
  check(purlOrName: string, version?: string, options?: CheckOptions): CheckResult | VersionlessCheckResult;
  /** Judges an iterable of components against this instance's rules. */
  checkAll(items: Iterable<CheckAllItem>): CheckAllResult;
  /** Returns the recommended replacement component for a deprecated package, or null. */
  replacementFor(purl: string, version: string): string | null;
  /** Returns lifecycle rules that apply to a component. */
  rulesFor(purl: string, options?: RulesForOptions): Rule[];
}

const checkEventByLifecycle: Record<LifecycleEvent, CheckMatch["event"]> = {
  deprecated: "deprecated",
  "end-of-support": "unsupported",
  "end-of-life": "end-of-life",
  removed: "removed",
  "scheduled-end-of-life": "scheduled",
  "end-of-active-support": "scheduled",
  "end-of-extended-support": "scheduled",
};

const statusPrecedence = lifecycleEventPrecedence.map((event) => checkEventByLifecycle[event]);

function statusFromMatches(matches: readonly CheckMatch[]): CheckStatus {
  if (matches.length === 0) return "ok";
  return statusPrecedence.find((event) => matches.some((match) => match.event === event)) ?? matches[0]!.event;
}

function toCheckMatch(rule: RegistryV2Rule, version: string, asOf: string | undefined): CheckMatch {
  const date = deadlineForVersion(rule, version) ?? null;
  const match: CheckMatch = {
    ruleId: rule.id,
    event: checkEventByLifecycle[rule.event],
    date,
    daysLeft: asOf === undefined ? null : daysUntil(date, asOf),
    replacement: rule.replacement ?? null,
    sources: rule.sources,
    reviewedAt: rule.provenance.reviewedAt,
    confidence: confidenceOf(rule),
  };
  const observation = unpatchedAfterEol(rule, asOf);
  if (observation) match.unpatchedAfterEol = observation;
  if (rule.replacements && rule.replacements.length > 0) {
    match.replacements = rule.replacements;
  }
  return match;
}

/**
 * Creates an isolated Ebb instance loaded with only the specified ecosystems.
 */
export function createEbb(options: CreateEbbOptions): EbbInstance {
  if (!options || !Array.isArray(options.ecosystems)) {
    throw new TypeError("createEbb requires an options object with an 'ecosystems' array.");
  }

  const loadedNames: string[] = [];
  const allRules: RegistryV2Rule[] = [];
  const versionIndex = new Map<string, RegistryV2Rule[]>();
  const fullIndex = new Map<string, RegistryV2Rule[]>();
  const evidenceIndex = new Map<string, UnmaintainedEvidence[]>();
  const runtimeIndex = new Map<string, RuntimeSupport>();
  const statementIndex = new Map<string, SupportStatement>();
  const supportClaims: SupportContextClaim[] = [];
  const supportFixes: SupportContextFix[] = [];

  function indexSupportContext(data: SupportContextData | undefined) {
    if (!data) return;
    supportClaims.push(...data.claims);
    supportFixes.push(...(data.fixes ?? []));
  }

  function indexEvidence(rows: readonly UnmaintainedPackage[] = []) {
    for (const { purl, evidence } of rows) {
      const existing = evidenceIndex.get(purl) ?? [];
      existing.push(...evidence);
      evidenceIndex.set(purl, existing);
    }
  }

  function indexRules(rulesList: readonly RegistryV2Rule[]) {
    const mutableRules = [...rulesList];
    compileRulesVers(mutableRules);
    for (const rule of mutableRules) {
      allRules.push(rule);
      const identity = purlIdentity(rule.purl);
      if (rule.runtimeSupport) runtimeIndex.set(identity, rule.runtimeSupport);
      const fullBucket = fullIndex.get(identity);
      if (fullBucket) fullBucket.push(rule);
      else fullIndex.set(identity, [rule]);

      if (isComponentRule(rule)) {
        const verBucket = versionIndex.get(identity);
        if (verBucket) verBucket.push(rule);
        else versionIndex.set(identity, [rule]);
      }
    }
  }

  for (const input of options.ecosystems) {
    if (typeof input === "string") {
      loadedNames.push(input);
      const rules = loadEcosystemSync(input);
      indexRules(rules);
      indexEvidence(loadedUnmaintained.get(input));
      for (const row of loadedRuntimeSupport.get(input) ?? []) runtimeIndex.set(row.purl, row);
      for (const row of loadedSupportStatements.get(input) ?? []) statementIndex.set(row.purl, row);
      indexSupportContext(loadSupportContextData(input));
    } else if (Array.isArray(input)) {
      indexRules(input as RegistryV2Rule[]);
      const first = (input as RegistryV2Rule[])[0];
      if (first?.ecosystem) loadedNames.push(first.ecosystem);
    } else if (input && typeof input === "object" && "rules" in input) {
      const dataInput = input as EcosystemDataInput;
      if (dataInput.ecosystem) loadedNames.push(dataInput.ecosystem);
      indexRules(dataInput.rules);
      indexEvidence(dataInput.data?.unmaintained);
      for (const row of dataInput.data?.runtimeSupport ?? []) runtimeIndex.set(row.purl, row);
      for (const row of dataInput.data?.supportStatements ?? []) statementIndex.set(row.purl, row);
      indexSupportContext(dataInput.data?.supportContext);
    }
  }

  const productCatalog: ProductRecord[] = productsFromRules(allRules);

  function candidatesFor(purlOrName: string): {
    rules: readonly RegistryV2Rule[];
    matchedVia?: "alias";
    evidence?: readonly UnmaintainedEvidence[] | undefined;
    runtime?: RuntimeSupport | undefined;
    statement?: SupportStatement | undefined;
  } {
    if (purlOrName.toLowerCase().startsWith("pkg:")) {
      const identity = purlIdentity(parsePurl(normalizePurl(purlOrName)));
      const runtime = runtimeIndex.get(identity);
      const evidence = evidenceIndex.get(identity);
      const statement = statementIndex.get(identity);
      if (fullIndex.has(identity)) return { rules: versionIndex.get(identity) ?? [], evidence, runtime, statement };
      const alias = registeredRuleAlias(identity);
      return alias
        ? {
            rules: versionIndex.get(alias) ?? [],
            matchedVia: "alias",
            runtime: runtime ?? runtimeIndex.get(alias),
            evidence: evidence ?? evidenceIndex.get(alias),
            statement: statement ?? statementIndex.get(alias),
          }
        : { rules: [], evidence, runtime, statement };
    }
    const ranked = rankProductsForName(purlOrName, productCatalog);
    if (ranked.length === 0) return { rules: [] };
    const widest = ranked[0] as ProductRecord;
    if (ranked.length === 1 || widest.rules.length > (ranked[1] as ProductRecord).rules.length) {
      const identity = purlIdentity(widest.purl);
      return {
        rules: versionIndex.get(identity) ?? [],
        runtime: runtimeIndex.get(identity),
        evidence: evidenceIndex.get(identity),
        statement: statementIndex.get(identity),
      };
    }
    return { rules: [] };
  }

  function instanceCheck(purlOrName: string, version: string, checkOptions?: CheckOptions | string): CheckResult;
  function instanceCheck(
    purlOrName: string,
    version?: string,
    checkOptions?: CheckOptions,
  ): CheckResult | VersionlessCheckResult;
  function instanceCheck(
    purlOrName: string,
    versionInput?: string,
    checkOptions?: CheckOptions | string,
  ): CheckResult | VersionlessCheckResult {
    const effectiveAsOf = checkReferenceDay(checkOptions) ?? options.asOf;
    if (effectiveAsOf !== undefined) daysUntil(null, effectiveAsOf);
    const explicitContext =
      typeof checkOptions === "object" && checkOptions !== null ? checkOptions.context : undefined;
    const normalizedSupport = normalizeSupportContext(purlOrName, explicitContext);
    const cpe = isCpeInput(purlOrName) ? resolveCpe(purlOrName) : undefined;
    const {
      rules: candidates,
      matchedVia,
      evidence,
      runtime,
      statement,
    } = cpe && !cpe.purl ? { rules: [] } : candidatesFor(cpe?.purl ?? purlOrName);
    const alias = cpe?.purl ? "alias" : matchedVia;
    const version = cpe ? (versionInput ?? cpe.version) : versionForCheck(purlOrName, versionInput);
    if (version === undefined) return checkWithoutVersion(candidates, effectiveAsOf, alias, evidence, runtime);
    const normalised = resolveVersionForCheck(purlOrName, version);
    const effectiveVersion = normalised === normalizeVersionInput(version) ? version : normalised;

    const matching = candidates.filter((rule) => ruleMatchesVersion(rule, effectiveVersion, normalised));
    const matches = orderMatches(
      matching.map((rule) => {
        const match = toCheckMatch(rule, normalised, effectiveAsOf);
        if (alias) match.matchedVia = alias;
        return match;
      }),
    );
    let supportContext: SupportContextReport | undefined;
    if (normalizedSupport.requested) {
      const subject = cpe?.purl ?? (purlOrName.toLowerCase().startsWith("pkg:") ? purlOrName : matching[0]?.purl);
      if (subject) {
        supportContext = resolveSupportContext({
          purl: purlIdentity(parsePurl(normalizePurl(subject))),
          version,
          normalizedVersion: normalised,
          ...(effectiveAsOf !== undefined ? { asOf: effectiveAsOf } : {}),
          context: normalizedSupport.context,
          snapshot: { source: "instance", version: null, contentDigest: null },
          snapshotKey: "instance",
          claims: supportClaims,
          fixes: supportFixes,
        });
      }
    }

    let status: CheckStatus = candidates.length === 0 ? "no-data" : statusFromMatches(matches);
    let reason: CheckResult["reason"];
    if (status === "ok" && beforeOldestFinishedLine(candidates, effectiveVersion, normalised)) {
      status = "no-data";
      reason = "before-oldest-line";
    }
    return {
      schemaVersion: RESULT_SCHEMA_VERSION,
      ...checkUnmaintained(evidence, matching, effectiveAsOf),
      ...checkRuntimeSupport(runtime, effectiveAsOf),
      status,
      matches,
      version,
      ...(effectiveAsOf !== undefined ? { asOf: effectiveAsOf } : {}),
      ...(reason !== undefined ? { reason } : {}),
      ...(candidates.length === 0 ? { coverage: "none" as const } : {}),
      ...(reason === undefined ? judgeStatement(statement, status, normalised) : {}),
      ...(supportContext ? { supportContext } : {}),
      ...(typeof checkOptions === "object" && checkOptions.lineStates
        ? checkLineState(checkOptions.lineStates, lineStatePurl(cpe?.purl ?? purlOrName), normalised, effectiveAsOf)
        : {}),
    };
  }

  function lineStatePurl(subject: string): string | undefined {
    if (!subject.toLowerCase().startsWith("pkg:")) return;
    return purlIdentity(parsePurl(normalizePurl(subject)));
  }

  function instanceRulesFor(purl: string, rulesOptions?: RulesForOptions): Rule[] {
    const identity = purlIdentity(parsePurl(normalizePurl(purl)));
    const rules = fullIndex.get(identity) ?? fullIndex.get(registeredRuleAlias(identity) ?? identity) ?? [];
    if (!rulesOptions?.event) return [...rules];
    return rules.filter((rule) => rule.event === rulesOptions.event);
  }

  function instanceReplacementFor(purl: string, version: string): string | null {
    const { matches } = instanceCheck(purl, version);
    const match = matches.find((entry) => entry.replacement !== null && entry.replacement.trim() !== "");
    if (!match || match.replacement === null) return null;
    const formatted = formatReplacement(purl, match.ruleId, match.replacement);
    return formatted === null || formatted.trim() === "" ? null : formatted;
  }

  function instanceCheckAll(items: Iterable<CheckAllItem>): CheckAllResult {
    return checkAllWith(items, instanceCheck);
  }

  return {
    loadedEcosystems: Object.freeze([...new Set(loadedNames)]),
    check: instanceCheck,
    checkAll: instanceCheckAll,
    replacementFor: instanceReplacementFor,
    rulesFor: instanceRulesFor,
  };
}
