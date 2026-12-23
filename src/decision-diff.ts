/**
 * `decisionDiff()`: separates the effect of elapsed time from the effect of revised evidence by evaluating one
 * version on two days against two snapshots. Offline; a missing snapshot is an error, never a substitution.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { asOf } from "./as-of.js";
import { resolveVersionForCheck, versionForCheck } from "./check-core.js";
import { ruleEcosystems } from "./data/load.js";
import { resolveActiveDataSync } from "./data-source.js";
import { diffRules, type RuleFieldChange } from "./diff.js";
import { EbbError } from "./errors.js";
import { normalizePurl, parsePurl, purlIdentity } from "./purl.js";
import { registeredRuleAlias } from "./purl-alias.js";
import { isIsoDate, validateRegistryV2, type RegistryV2, type RegistryV2Rule } from "./registry.js";
import {
  normalizeSupportContext,
  resolveSupportContext,
  type NormalizedSupportContext,
  type SupportContext,
  type SupportContextData,
  type SupportContextLayer,
  type SupportContextStatus,
} from "./support-context.js";
import { VERSION } from "./version.js";

/**
 * One side's evidence: `"bundled"`, a cached data version such as `2026.10.01` (signature verified), the path of an
 * `ebb.registry.v2` JSON file, or such a document itself. Files and documents are reported as `caller-supplied`.
 */
export type DecisionDiffSnapshot = string | DecisionDiffDocument;

/** A caller-supplied snapshot in the `ebb.registry.v2` shape. */
export interface DecisionDiffDocument {
  /** Registry contract identifier. */
  readonly schemaVersion: "ebb.registry.v2";
  /** Registry ecosystem of the rules. */
  readonly ecosystem: string;
  /** Lifecycle rules of the snapshot. */
  readonly rules: readonly RegistryV2Rule[];
  /** Support-context claims of the snapshot. */
  readonly supportContext?: SupportContextData;
}

/** Inputs of one decision diff. */
export interface DecisionDiffOptions {
  /** Package URL or product name of the component. */
  readonly purl: string;
  /** Exact version; may instead be embedded in the PURL. */
  readonly version?: string;
  /** Explicit deployment context, evaluated against each snapshot's support claims. */
  readonly context?: SupportContext;
  /** Earlier or first UTC day (YYYY-MM-DD). */
  readonly from: string;
  /** Later or second UTC day (YYYY-MM-DD). */
  readonly to: string;
  /** The two snapshots to evaluate both days against. */
  readonly snapshots: { readonly from: DecisionDiffSnapshot; readonly to: DecisionDiffSnapshot };
  /** Directory holding downloaded data versions. */
  readonly cacheDirectory?: string;
}

/** Identity of one evaluated snapshot. */
export interface DecisionDiffSnapshotIdentity {
  /** How the evidence was established. */
  readonly verification: "bundled" | "signed" | "caller-supplied";
  /** Data version, or null for caller-supplied documents. */
  readonly version: string | null;
  /** Content digest, when known. */
  readonly contentDigest: string | null;
}

/** The verdict on one day against one snapshot. */
export interface DecisionDiffEvaluation {
  /** Evaluated UTC day. */
  readonly date: string;
  /** Which snapshot supplied the evidence. */
  readonly snapshot: "from" | "to";
  /** `none` when the snapshot holds no rule for the component. */
  readonly coverage: "covered" | "none";
  /** Lifecycle verdict, or `unknown` without coverage. */
  readonly outcome: string;
  /** Decisive deadline, or null. */
  readonly deadline: string | null;
  /** Precision of the deadline, or null without one. */
  readonly precision: "day" | "month" | null;
  /** Ids of the rules in effect. */
  readonly ruleIds: readonly string[];
  /** Sources of the rules in effect. */
  readonly sources: readonly { readonly url: string; readonly title: string }[];
  /** Support layer outcomes, when a context was requested. */
  readonly layers?: readonly { readonly layer: SupportContextLayer; readonly status: SupportContextStatus }[];
}

/** What changed the decision. */
export type DecisionDiffEffect = "time-only" | "data-only" | "combined" | "unchanged" | "indeterminate";

/** Machine-readable reason behind the effect. */
export type DecisionDiffReason =
  | "time-changes-decision"
  | "data-changes-decision"
  | "interaction"
  | "endpoints-agree"
  | "evidence-added"
  | "evidence-removed"
  | "evidence-revised-only"
  | "missing-coverage";

/** The relevant rule differences, from the first snapshot to the second. */
export interface DecisionDiffRuleChanges {
  /** Rules only in the second snapshot. */
  readonly added: readonly string[];
  /** Rules only in the first snapshot. */
  readonly removed: readonly string[];
  /** Rules whose fields differ. */
  readonly changed: readonly { readonly id: string; readonly changes: readonly RuleFieldChange[] }[];
  /** Rules renamed between the snapshots. */
  readonly renamed: readonly { readonly from: string; readonly to: string }[];
}

/** The `ebb.decision-diff.v1` document. */
export interface DecisionDiffResult {
  /** Contract identifier. */
  readonly schemaVersion: "ebb.decision-diff.v1";
  /** The engine that produced all four evaluations. */
  readonly engine: { readonly version: string };
  /** The pinned question. */
  readonly query: {
    readonly purl: string;
    readonly version: string;
    readonly from: string;
    readonly to: string;
    readonly context?: NormalizedSupportContext;
  };
  /** Identities of both snapshots. */
  readonly snapshots: { readonly from: DecisionDiffSnapshotIdentity; readonly to: DecisionDiffSnapshotIdentity };
  /** `<day><Data>`: the first word picks the day, the second the snapshot. */
  readonly evaluations: {
    readonly fromDateFromData: DecisionDiffEvaluation;
    readonly toDateFromData: DecisionDiffEvaluation;
    readonly fromDateToData: DecisionDiffEvaluation;
    readonly toDateToData: DecisionDiffEvaluation;
  };
  /** What changed the decision. */
  readonly effect: DecisionDiffEffect;
  /** True when elapsed time affects the decision differently under the two snapshots. */
  readonly interaction: boolean;
  /** Machine-readable reasons. */
  readonly reasons: readonly DecisionDiffReason[];
  /** Concise explanation. */
  readonly explanation: string;
  /** Relevant rule differences. */
  readonly ruleChanges: DecisionDiffRuleChanges;
}

interface LoadedSnapshot {
  identity: DecisionDiffSnapshotIdentity;
  rules: RegistryV2Rule[];
  support: SupportContextData;
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

function loadSnapshot(
  snapshot: DecisionDiffSnapshot,
  identities: readonly string[],
  cacheDirectory: string | undefined,
): LoadedSnapshot {
  const documents: RegistryV2[] = [];
  let identity: DecisionDiffSnapshotIdentity;
  if (typeof snapshot !== "string" || snapshot.endsWith(".json")) {
    let value: unknown = snapshot;
    if (typeof snapshot === "string") {
      try {
        value = JSON.parse(readFileSync(snapshot, "utf8"));
      } catch (error) {
        throw new EbbError("data-unavailable", `Cannot read snapshot ${snapshot}: ${(error as Error).message}`);
      }
    }
    const document = validateRegistryV2(value);
    documents.push(document);
    identity = { verification: "caller-supplied", version: null, contentDigest: sha256(JSON.stringify(document)) };
  } else {
    const data = resolveActiveDataSync({
      pinnedVersion: snapshot,
      ...(cacheDirectory !== undefined && { cacheDirectory }),
    });
    const ecosystems = new Set(
      identities.flatMap((id) => [...ruleEcosystems(id), ...(data.registryOwners?.(id) ?? [])]),
    );
    for (const ecosystem of ecosystems) {
      try {
        documents.push(data.readSync(`registry/${ecosystem}.json`) as RegistryV2);
      } catch {
        // A snapshot without this registry has no coverage for it.
      }
    }
    identity = {
      verification: data.info.source === "bundled" ? "bundled" : "signed",
      version: data.info.version,
      contentDigest: data.info.contentDigest,
    };
  }
  return {
    identity,
    // The snapshot is the evidence cutoff: asOf() must not hide its rules by observation day.
    rules: documents
      .flatMap((document) => document.rules)
      .filter((rule) => identities.includes(purlIdentity(parsePurl(normalizePurl(rule.purl)))))
      .map((rule) => ({ ...rule, purl: identities[0]!, provenance: { ...rule.provenance, observedAt: "0000-01-01" } })),
    support: {
      claims: documents.flatMap((document) => document.supportContext?.claims ?? []),
      fixes: documents.flatMap((document) => document.supportContext?.fixes ?? []),
    },
  };
}

const sourceUrls = (evaluation: DecisionDiffEvaluation) => JSON.stringify(evaluation.sources.map((s) => s.url).sort());

/** Everything that counts as the decision; rule ids and sources are evidence, not the decision. */
const decision = (e: DecisionDiffEvaluation) => JSON.stringify([e.outcome, e.deadline, e.precision, e.layers ?? null]);

/** Evaluates one version on two days against two snapshots and says what changed the decision. */
export function decisionDiff(options: DecisionDiffOptions): DecisionDiffResult {
  for (const day of [options.from, options.to]) {
    if (!isIsoDate(day)) throw new EbbError("invalid-date", `"${day}" is not a date (YYYY-MM-DD).`);
  }
  if (!options.snapshots?.from || !options.snapshots.to) {
    throw new EbbError("data-unavailable", "decisionDiff() needs both snapshots.from and snapshots.to.");
  }
  const version = versionForCheck(options.purl, options.version);
  if (!version) throw new EbbError("invalid-version", `Version is required for "${options.purl}".`);
  const normalised = resolveVersionForCheck(options.purl, version);
  const identity = purlIdentity(
    parsePurl(
      normalizePurl(options.purl.toLowerCase().startsWith("pkg:") ? options.purl : `pkg:generic/${options.purl}`),
    ),
  );
  const alias = registeredRuleAlias(identity);
  const identities = alias ? [identity, alias] : [identity];
  const support = normalizeSupportContext(options.purl, options.context);
  const snapshots = {
    from: loadSnapshot(options.snapshots.from, identities, options.cacheDirectory),
    to: loadSnapshot(options.snapshots.to, identities, options.cacheDirectory),
  };

  function evaluate(date: string, side: "from" | "to"): DecisionDiffEvaluation {
    const snapshot = snapshots[side];
    const result = asOf(date, { rules: snapshot.rules }).check(identity, version!);
    const covered = snapshot.rules.length > 0;
    const decisive = result.matches.find((match) => match.date !== null);
    const month = snapshot.rules.find((rule) => rule.id === decisive?.ruleId)?.endOfLifeMonth !== undefined;
    const layers = support.requested
      ? resolveSupportContext({
          purl: identity,
          version: version!,
          normalizedVersion: normalised,
          asOf: date,
          context: support.context,
          snapshot: { source: snapshot.identity.verification, ...snapshot.identity },
          snapshotKey: `decision-diff:${sha256(JSON.stringify(snapshot.support))}`,
          claims: snapshot.support.claims,
          fixes: snapshot.support.fixes,
        }).layers.map(({ layer, status }) => ({ layer, status }))
      : undefined;
    const sources = new Map(result.matches.flatMap((m) => m.sources).map((s) => [s.url, s.title]));
    return {
      date,
      snapshot: side,
      coverage: covered ? "covered" : "none",
      outcome: covered ? result.status : "unknown",
      deadline: decisive?.date ?? null,
      precision: decisive ? (month ? "month" : "day") : null,
      ruleIds: result.matches.map((match) => match.ruleId),
      sources: Array.from(sources, ([url, title]) => ({ url, title })),
      ...(layers && { layers }),
    };
  }

  const evaluations = {
    fromDateFromData: evaluate(options.from, "from"),
    toDateFromData: evaluate(options.to, "from"),
    fromDateToData: evaluate(options.from, "to"),
    toDateToData: evaluate(options.to, "to"),
  };
  const [a, b, c, d] = Object.values(evaluations).map(decision) as [string, string, string, string];
  const time = a !== b || c !== d;
  const data = a !== c || b !== d;
  // One factor matters only at one setting of the other.
  const interaction = (a !== b) !== (c !== d) || (a !== c) !== (b !== d);

  const diff = diffRules(snapshots.from.rules, snapshots.to.rules);
  const ruleChanges: DecisionDiffRuleChanges = {
    added: diff.added.map((rule) => rule.id).sort(),
    removed: diff.removed.map((rule) => rule.id).sort(),
    changed: diff.changed.map(({ id, changes }) => ({ id, changes })),
    renamed: diff.renamed.map(({ fromId, toId }) => ({ from: fromId, to: toId })),
  };
  const revised =
    ruleChanges.added.length + ruleChanges.removed.length + ruleChanges.changed.length > 0 ||
    sourceUrls(evaluations.fromDateFromData) !== sourceUrls(evaluations.fromDateToData) ||
    sourceUrls(evaluations.toDateFromData) !== sourceUrls(evaluations.toDateToData);
  const missing = Object.values(evaluations).some((e) => e.coverage === "none");

  const effect: DecisionDiffEffect = missing
    ? "indeterminate"
    : time && data
      ? "combined"
      : time
        ? "time-only"
        : data
          ? "data-only"
          : "unchanged";
  const flags: Record<DecisionDiffReason, boolean> = {
    "missing-coverage": missing,
    "time-changes-decision": !missing && time,
    "data-changes-decision": !missing && data,
    interaction: !missing && interaction,
    "endpoints-agree": !missing && a === d && (time || data),
    "evidence-added": ruleChanges.added.length > 0,
    "evidence-removed": ruleChanges.removed.length > 0,
    "evidence-revised-only": !data && revised,
  };

  const describe = (e: DecisionDiffEvaluation) => (e.deadline ? `${e.outcome} (deadline ${e.deadline})` : e.outcome);
  const { fromDateFromData, toDateFromData, fromDateToData, toDateToData } = evaluations;
  const explanation = missing
    ? "A snapshot has no evidence for this component, so no cause can be named."
    : `From ${options.from} to ${options.to} the first snapshot goes ${describe(fromDateFromData)} → ${describe(toDateFromData)} and the second ${describe(fromDateToData)} → ${describe(toDateToData)}.`;

  return {
    schemaVersion: "ebb.decision-diff.v1",
    engine: { version: VERSION },
    query: {
      purl: identity,
      version,
      from: options.from,
      to: options.to,
      ...(support.requested && { context: support.context }),
    },
    snapshots: { from: snapshots.from.identity, to: snapshots.to.identity },
    evaluations,
    effect,
    interaction: flags.interaction,
    reasons: (Object.keys(flags) as DecisionDiffReason[]).filter((reason) => flags[reason]),
    explanation,
    ruleChanges,
  };
}

/** Concise text form shared by the CLI and MCP. */
export function formatDecisionDiffText(result: DecisionDiffResult): string {
  const { query, evaluations } = result;
  const rows = Object.values(evaluations).map(
    (e) => `  ${e.date}  ${e.snapshot} data  ${e.outcome}${e.deadline ? `, deadline ${e.deadline}` : ""}`,
  );
  return [
    `ebb decision-diff ${query.purl}@${query.version}: ${query.from} → ${query.to}`,
    `Effect: ${result.effect}${result.reasons.length ? ` (${result.reasons.join(", ")})` : ""}`,
    result.explanation,
    ...rows,
  ].join("\n");
}
