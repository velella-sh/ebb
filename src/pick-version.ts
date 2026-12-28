/**
 * `supportedVersions`: which release lines Ebb knows, and which one it would take.
 * A line is named by a single-step VERS range or a recorded line deadline. Ebb does not
 * invent lines it has no rule for, and it does not call a line supported.
 */

import { CheckError, resolveCandidateRules } from "./check-core.js";
import { EbbError } from "./errors.js";
import { productsFromRules, rankProductsForName } from "./product-name.js";
import { sameRuleIdentity } from "./purl-alias.js";
import { normalizePurl, parsePurl, purlIdentity } from "./purl.js";
import { deadlineForVersion, isComponentRule, isIsoDate, lifecycleEventPrecedence } from "./registry.js";
import type { LifecycleEvent, RegistryV2Rule } from "./registry.js";
import { daysLeft } from "./result.js";
import { releaseLineFromVers, ruleCoversLineRange } from "./rule-versions.js";
import { parseVers, versContains, versionScheme } from "./vers.js";

/** How far ahead an end date must sit before Ebb will recommend that line. */
const RECOMMEND_AFTER_DAYS = 180;

/** `ended` is on or before the reference day, `ending` is later, `no-known-end` has no date. */
export type ReleaseLineStatus = "ended" | "ending" | "no-known-end";

/** One release line taken from the rule that carries the most serious event for that line. */
export interface ReleaseLine {
  /** Stable identifier of the release line. */
  readonly id: string;
  /** Version range that describes the release line. */
  readonly vers: string;
  /** Support classification at the reference day. */
  readonly status: ReleaseLineStatus;
  /** Support deadline as a UTC calendar day, or null when the deadline is unknown. */
  readonly endDate: string | null;
  /** Registry rule that supplies the release-line evidence. */
  readonly ruleId: string;
  /** Lifecycle event associated with the release line. */
  readonly event: LifecycleEvent;
  /** UTC day the vendor started the release line, when a rule records it. */
  readonly releaseDate?: string;
  /** True only when a cited vendor source designates the line long-term support. Absent means unknown or not designated. */
  readonly lts?: true;
}

/** The line Ebb would take, with the sentence that explains the choice. */
export interface VersionRecommendation {
  /** Identifier of the recommended release line. */
  readonly lineId: string;
  /** Explanation of the version recommendation. */
  readonly reason: string;
}

/** Options for evaluating the supported release lines of a component. */
export interface SupportedVersionsOptions {
  /** Reference day (`YYYY-MM-DD`). When omitted, the UTC calendar day is read once. */
  readonly asOf?: string | undefined;
  /** Rules to read instead of the active registry. Observed-at filtering still applies. */
  readonly rules?: readonly RegistryV2Rule[] | undefined;
  /** When true, only lines a vendor designates long-term support can be recommended. Defaults to false. */
  readonly ltsOnly?: boolean | undefined;
}

/** Release lines, the recommendation, and whether the numbered lines have gaps. */
export interface SupportedVersionsResult {
  /** Canonical package URL, or null when a product name matches nothing. */
  readonly purl: string | null;
  /** UTC calendar day used to evaluate support status. */
  readonly asOf: string;
  /** Known release lines and their support status. */
  readonly lines: readonly ReleaseLine[];
  /** Preferred release line and the reason it was selected. */
  readonly recommendation: VersionRecommendation | null;
  /** Why that line was chosen, or why none was. */
  readonly reason: string;
  /**
   * True only when a `*` rule covers every version, or the numbered lines from the oldest
   * known line through the newest have no gap. A note about versions newer than the last
   * rule does not by itself make this false.
   */
  readonly complete: boolean;
  /** Notes describing limits or caveats in the recommendation. */
  readonly notes: readonly string[];
}

function requireIsoDate(value: string): void {
  if (!isIsoDate(value)) throw new EbbError("invalid-date", `"${value}" is not a date (YYYY-MM-DD).`);
}

/** The UTC calendar day. Called only when the caller did not pass `asOf`. */
function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function effectiveEvent(rule: RegistryV2Rule, deadline: string | undefined, asOf: string): LifecycleEvent {
  if (rule.event === "scheduled-end-of-life" && deadline !== undefined && deadline <= asOf) {
    return "end-of-life";
  }
  return rule.event;
}

function seriousness(event: LifecycleEvent): number {
  const index = lifecycleEventPrecedence.indexOf(event);
  return index === -1 ? lifecycleEventPrecedence.length : index;
}

function lineStatus(event: LifecycleEvent, deadline: string | undefined, asOf: string): ReleaseLineStatus {
  if (deadline !== undefined) return deadline <= asOf ? "ended" : "ending";
  if (event === "scheduled-end-of-life" || event === "end-of-active-support") return "no-known-end";
  return "ended";
}

interface SelectedRules {
  readonly purl: string | null;
  readonly rules: readonly RegistryV2Rule[];
}

function selectCustom(purlOrName: string, rules: readonly RegistryV2Rule[]): SelectedRules {
  if (purlOrName.toLowerCase().startsWith("pkg:")) {
    const identity = purlIdentity(parsePurl(normalizePurl(purlOrName)));
    return { purl: identity, rules: rules.filter((rule) => sameRuleIdentity(identity, purlIdentity(rule.purl))) };
  }
  const ranked = rankProductsForName(purlOrName, productsFromRules(rules));
  const widest = ranked[0];
  if (!widest) return { purl: null, rules: [] };
  const next = ranked[1];
  if (next && widest.rules.length <= next.rules.length) {
    throw new CheckError(
      `Ambiguous product name "${purlOrName}". Matches: ${ranked.map((product) => `"${product.purl}"`).join(", ")}.`,
    );
  }
  return { purl: purlIdentity(widest.purl), rules: widest.rules };
}

function selectRules(purlOrName: string, custom: readonly RegistryV2Rule[] | undefined): SelectedRules {
  if (custom !== undefined) return selectCustom(purlOrName, custom);
  if (purlOrName.toLowerCase().startsWith("pkg:")) {
    const identity = purlIdentity(parsePurl(normalizePurl(purlOrName)));
    return { purl: identity, rules: resolveCandidateRules(purlOrName) };
  }
  try {
    const rules = resolveCandidateRules(purlOrName);
    return { purl: rules[0] ? purlIdentity(rules[0].purl) : null, rules };
  } catch (error) {
    if (error instanceof CheckError && error.message.startsWith("Unknown product ")) {
      return { purl: null, rules: [] };
    }
    throw error;
  }
}

type UnboundedKind = "below" | "above" | "other";

function unboundedKind(vers: string): UnboundedKind {
  const parsed = parseVers(vers);
  const bounds = parsed.constraints.filter(
    (constraint) => constraint.comparator !== "=" && constraint.comparator !== "!=",
  );
  const lower = bounds.filter((constraint) => constraint.comparator === ">" || constraint.comparator === ">=");
  const upper = bounds.filter((constraint) => constraint.comparator === "<" || constraint.comparator === "<=");
  if (upper.length > 0 && lower.length === 0) return "below";
  if (lower.length > 0 && upper.length === 0) return "above";
  return "other";
}

interface BuiltLine {
  readonly line: ReleaseLine;
  readonly lower: string;
  readonly scheme: string;
}

interface LineCandidate {
  readonly rule: RegistryV2Rule;
  readonly lower: string;
  readonly scheme: string;
  readonly vers: string;
  readonly deadline: string | undefined;
  /** Start day of one line inside a grouped rule. */
  readonly start?: string | undefined;
}

/** A grouped rule records per-line start days under `x-release-line.lines`. */
function lineStart(rule: RegistryV2Rule, line: string): string | undefined {
  const lines = rule["x-release-line"]?.lines as Record<string, { releaseDate?: unknown }> | undefined;
  const day = lines?.[line]?.releaseDate;
  return typeof day === "string" && isIsoDate(day) ? day : undefined;
}

function chooseLine(current: LineCandidate | undefined, candidate: LineCandidate, asOf: string): LineCandidate {
  if (!current) return candidate;
  const byEvent =
    seriousness(effectiveEvent(candidate.rule, candidate.deadline, asOf)) -
    seriousness(effectiveEvent(current.rule, current.deadline, asOf));
  if (byEvent !== 0) return byEvent < 0 ? candidate : current;
  const candidateDate = candidate.deadline ?? "9999-12-31";
  const currentDate = current.deadline ?? "9999-12-31";
  if (candidateDate !== currentDate) return candidateDate < currentDate ? candidate : current;
  return candidate.rule.id < current.rule.id ? candidate : current;
}

function addDatedLines(rule: RegistryV2Rule, byLine: Map<string, LineCandidate>, asOf: string): void {
  const deadlines = Object.entries(rule.releaseLineDeadlines ?? rule["x-release-line-deadlines"] ?? {});
  if (deadlines.length === 0) return;
  const { scheme } = parseVers(rule.vers);
  for (const [line, deadline] of deadlines) {
    const [major, minor] = line.split(".").map(Number);
    if (!Number.isSafeInteger(major) || major === undefined || !isIsoDate(deadline)) continue;
    if (minor === undefined && deadlines.some(([key, day]) => key.startsWith(`${major}.`) && day !== deadline)) {
      continue;
    }
    if (minor !== undefined && !Number.isSafeInteger(minor)) continue;
    const id = minor === undefined ? `${major}.x` : line;
    const lower = minor === undefined ? `${major}.0.0` : `${major}.${minor}.0`;
    const upper = minor === undefined ? `${major + 1}.0.0` : `${major}.${minor + 1}.0`;
    const vers = `vers:${scheme}/>=${lower}|<${upper}`;
    if (ruleCoversLineRange(rule.vers, vers)) {
      byLine.set(
        id,
        chooseLine(byLine.get(id), { rule, lower, scheme, vers, deadline, start: lineStart(rule, line) }, asOf),
      );
    }
  }
}

const MAX_GAP_NOTES = 20;

function missingLineIds(lines: readonly ReleaseLine[]): string[] {
  const majors: number[] = [];
  const families = new Map<string, number[]>();
  for (const line of lines) {
    if (line.id === "*") continue;
    const major = /^(\d+)\.x$/.exec(line.id);
    if (major?.[1]) {
      majors.push(Number(major[1]));
      continue;
    }
    const parts = line.id.split(".");
    const step = Number(parts[parts.length - 1]);
    const family = parts.slice(0, -1).join(".");
    if (!Number.isInteger(step) || family === "") continue;
    const bucket = families.get(family) ?? [];
    bucket.push(step);
    families.set(family, bucket);
  }

  const missing: string[] = [];
  const sequences: [number[], string, string][] = [[majors, "", ".x"]];
  for (const [family, steps] of families) sequences.push([steps, `${family}.`, ""]);

  for (const [steps, prefix, suffix] of sequences) {
    const sorted = [...new Set(steps)].sort((left, right) => left - right);
    for (let index = 1; index < sorted.length; index++) {
      const previous = sorted[index - 1] ?? 0;
      const next = sorted[index] ?? previous;
      for (let number = previous + 1; number < next; number++) {
        missing.push(`${prefix}${number}${suffix}`);
        if (missing.length > MAX_GAP_NOTES) return missing;
      }
    }
  }
  return missing;
}

function sortBuilt(lines: readonly BuiltLine[]): BuiltLine[] {
  return [...lines].sort((left, right) => {
    if (left.line.id === "*") return -1;
    if (right.line.id === "*") return 1;
    if (left.scheme === right.scheme) return versionScheme(left.scheme).compare(left.lower, right.lower);
    return left.line.id.localeCompare(right.line.id, "en", { numeric: true });
  });
}

function recommend(
  lines: readonly ReleaseLine[],
  asOf: string,
  complete: boolean,
  ltsOnly = false,
): { recommendation: VersionRecommendation | null; reason: string } {
  const eligible = ltsOnly ? lines.filter((line) => line.lts === true) : lines;
  if (ltsOnly && eligible.length === 0) {
    return { recommendation: null, reason: "No known release line is designated long-term support by its vendor." };
  }
  const ending = eligible.filter((line) => line.status === "ending" && line.endDate !== null);
  if (ending.length === 0) {
    if (ltsOnly) {
      return {
        recommendation: null,
        reason: "No known long-term support release line is still supported with a known end date.",
      };
    }
    if (lines.length === 0) return { recommendation: null, reason: "Ebb has no release lines for this component." };
    if (lines.every((line) => line.status === "ended")) {
      return { recommendation: null, reason: "Every known release line has already ended." };
    }
    return { recommendation: null, reason: "No known release line has an end date, so Ebb recommends none." };
  }

  const latest = [...ending].sort((left, right) => {
    const byDate = (left.endDate ?? "").localeCompare(right.endDate ?? "");
    if (byDate !== 0) return byDate;
    return lines.indexOf(left) - lines.indexOf(right);
  })[ending.length - 1];
  if (!latest?.endDate) {
    return { recommendation: null, reason: "No known release line has an end date, so Ebb recommends none." };
  }

  if ((daysLeft(latest.endDate, asOf) ?? 0) <= RECOMMEND_AFTER_DAYS) {
    return {
      recommendation: null,
      reason: `The latest known end date is ${latest.endDate} (${latest.id}), which is within ${RECOMMEND_AFTER_DAYS} days, so Ebb recommends no line.`,
    };
  }

  const reason = complete
    ? `${latest.id} has the latest known end date (${latest.endDate}).`
    : `${latest.id} has the latest known end date (${latest.endDate}). The answer is incomplete.`;
  return { recommendation: { lineId: latest.id, reason }, reason };
}

function lineProbe(id: string): string | undefined {
  const major = /^(\d+)\.x$/.exec(id);
  if (major?.[1]) return `${major[1]}.0.0`;
  if (!/^\d+(?:\.\d+)+$/.test(id)) return undefined;
  const parts = id.split(".");
  while (parts.length < 3) parts.push("0");
  return parts.join(".");
}

function nextProbe(id: string): string | undefined {
  const major = /^(\d+)\.x$/.exec(id);
  if (major?.[1]) return `${Number(major[1]) + 1}.0.0`;
  if (!/^\d+(?:\.\d+)+$/.test(id)) return undefined;
  const parts = id.split(".").map((part) => Number(part));
  const last = parts.length - 1;
  parts[last] = (parts[last] ?? 0) + 1;
  while (parts.length < 3) parts.push(0);
  return parts.join(".");
}

function rangeCoversVersion(ranges: readonly string[], version: string | undefined): boolean {
  if (version === undefined) return false;
  return ranges.some((vers) => {
    try {
      return versContains(vers, version);
    } catch {
      return false;
    }
  });
}

function emptyResult(purl: string | null, asOf: string, note: string): SupportedVersionsResult {
  return {
    purl,
    asOf,
    lines: [],
    recommendation: null,
    reason: "Ebb has no release lines for this component.",
    complete: false,
    notes: [note],
  };
}

function evaluate(
  purlOrName: string,
  asOf: string,
  custom: readonly RegistryV2Rule[] | undefined,
  ltsOnly = false,
): SupportedVersionsResult {
  const selected = selectRules(purlOrName, custom);
  const releaseRules = selected.rules.filter(isComponentRule);
  const visible = releaseRules.filter((rule) => rule.provenance.observedAt <= asOf);
  if (visible.length === 0) {
    const note =
      selected.rules.length === 0
        ? "Ebb has no rules for this component."
        : releaseRules.length === 0
          ? "Ebb has rules for this component, but none of them name a release line."
          : "Ebb has no rules for this component as of this date.";
    return emptyResult(selected.purl, asOf, note);
  }

  const byLine = new Map<string, LineCandidate>();
  const below: string[] = [];
  const above: string[] = [];
  const residual: string[] = [];
  const spans: string[] = [];
  let other = 0;

  for (const rule of visible) {
    const bounds = releaseLineFromVers(rule.vers, rule.provenance.importer === "dev-tools");
    if (!bounds || (bounds.id === "*" && (rule.releaseLineDeadlines ?? rule["x-release-line-deadlines"]))) {
      addDatedLines(rule, byLine, asOf);
      residual.push(rule.vers);
      const kind = unboundedKind(rule.vers);
      if (kind === "below") below.push(rule.id);
      else if (kind === "above") above.push(rule.id);
      else {
        other += 1;
        spans.push(rule.vers);
      }
      continue;
    }
    const candidate = {
      rule,
      lower: bounds.lower,
      scheme: bounds.scheme,
      vers: rule.vers,
      deadline: deadlineForVersion(rule, bounds.lower),
    };
    byLine.set(bounds.id, chooseLine(byLine.get(bounds.id), candidate, asOf));
  }

  const built = sortBuilt(
    [...byLine.entries()].map(([id, chosen]) => {
      const event = effectiveEvent(chosen.rule, chosen.deadline, asOf);
      const endDate = chosen.deadline ?? null;
      return {
        lower: chosen.lower,
        scheme: chosen.scheme,
        line: {
          id,
          vers: chosen.vers,
          status: lineStatus(event, chosen.deadline, asOf),
          endDate,
          ruleId: chosen.rule.id,
          event,
          ...(chosen.vers === chosen.rule.vers && chosen.rule.releaseDate !== undefined
            ? { releaseDate: chosen.rule.releaseDate }
            : chosen.start !== undefined
              ? { releaseDate: chosen.start }
              : {}),
          ...(chosen.vers === chosen.rule.vers && chosen.rule.lts === true ? { lts: true as const } : {}),
        },
      };
    }),
  );
  const lines = built.map((entry) => entry.line);
  const hasStar = lines.some((line) => line.id === "*");
  const missing = hasStar ? [] : missingLineIds(lines);
  const newest = lines[lines.length - 1];
  const newerCovered = !hasStar && newest !== undefined && rangeCoversVersion(residual, nextProbe(newest.id));
  const spanPastNewest = !hasStar && newest !== undefined && rangeCoversVersion(spans, nextProbe(newest.id));
  const complete = hasStar || (lines.length > 0 && missing.length === 0 && !spanPastNewest);

  const notes: string[] = [];
  if (lines.length === 0) {
    notes.push("Ebb has rules for this component, but none of them name a single release line.");
  }
  for (const id of missing.slice(0, MAX_GAP_NOTES)) {
    if (rangeCoversVersion(residual, lineProbe(id))) {
      notes.push(`A rule covers ${id}, but not as its own release line.`);
    } else {
      notes.push(`No rule covers ${id}.`);
    }
  }
  if (missing.length > MAX_GAP_NOTES) notes.push("Additional gaps in release-line coverage were omitted.");
  if (!hasStar && below.length > 0 && lines.length > 0) {
    const oldest = lines.find((line) => line.id !== "*")?.id ?? lines[0]?.id;
    notes.push(
      `Versions older than ${oldest} are covered by ${below.join(", ")} as one open range, not as separate lines.`,
    );
  }
  if (above.length > 0) {
    const shown = above.slice(0, 3).join(", ");
    const extra = above.length > 3 ? ` and ${above.length - 3} more` : "";
    notes.push(`A rule covers versions upward without closing the release line (${shown}${extra}).`);
  }
  if (other > 0) notes.push("Some rules name individual versions or a span, not a single release line.");
  if (!hasStar && newest) {
    notes.push(
      newerCovered
        ? `A rule covers versions newer than ${newest.id}, but not as its own release line.`
        : `Ebb has no rule for versions newer than ${newest.id}.`,
    );
  }

  const { recommendation, reason } = recommend(lines, asOf, complete, ltsOnly);
  return { purl: selected.purl, asOf, lines, recommendation, reason, complete, notes };
}

/**
 * Lists the release lines Ebb can name for a component, and recommends the one whose known
 * end date is furthest ahead when that date is more than {@link RECOMMEND_AFTER_DAYS} days
 * after the reference day. An unknown component is an empty answer, not a supported one.
 * Passing `asOf` does not read the system clock.
 */
export function supportedVersions(purlOrName: string, options?: SupportedVersionsOptions): SupportedVersionsResult {
  const asOf = options?.asOf;
  if (asOf !== undefined) {
    requireIsoDate(asOf);
    return evaluate(purlOrName, asOf, options?.rules, options?.ltsOnly === true);
  }
  return evaluate(purlOrName, utcToday(), options?.rules, options?.ltsOnly === true);
}
