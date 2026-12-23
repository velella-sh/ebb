import type {
  ConsequenceMilestone,
  ConsequenceMilestoneDefinition,
  ConsequenceOperation,
  ConsequenceOperationState,
  ConsequenceScope,
  ConsequenceStatus,
  MatchConsequences,
} from "./domain.js";
import { EbbError } from "./errors.js";
import { isIsoDate, type LifecycleEvent } from "./registry.js";
import type { EvidenceSource, EvidenceSource as Source } from "./domain.js";

const precisionRank: Record<string, number> = { day: 0, month: 1, range: 2 };

function lastDayOfMonth(month: string): string {
  const [year, mon] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year!, mon!, 0));
  return date.toISOString().slice(0, 10);
}

/** Effective first and last UTC days of a milestone boundary. */
export function milestoneBounds(milestone: Pick<ConsequenceMilestone, "date" | "range" | "datePrecision">): {
  start: string;
  end: string;
} {
  if (milestone.datePrecision === "range" && milestone.range) {
    if (
      !isIsoDate(milestone.range.from) ||
      !isIsoDate(milestone.range.to) ||
      milestone.range.from > milestone.range.to
    ) {
      throw new EbbError("invalid-date", `Invalid consequence range ${milestone.range.from}..${milestone.range.to}.`);
    }
    return { start: milestone.range.from, end: milestone.range.to };
  }
  if (milestone.datePrecision === "month") {
    if (!milestone.date || !/^\d{4}-\d{2}$/.test(milestone.date)) {
      throw new EbbError("invalid-date", `Invalid consequence month "${milestone.date ?? ""}".`);
    }
    const start = `${milestone.date}-01`;
    if (!isIsoDate(start)) throw new EbbError("invalid-date", `Invalid consequence month "${milestone.date}".`);
    return { start, end: lastDayOfMonth(milestone.date) };
  }
  if (!milestone.date || !isIsoDate(milestone.date)) {
    throw new EbbError("invalid-date", `Invalid consequence date "${milestone.date ?? ""}".`);
  }
  return { start: milestone.date, end: milestone.date };
}

function eventStatus(event: ConsequenceMilestone["event"]): ConsequenceStatus {
  switch (event) {
    case "deprecation":
      return "deprecated";
    case "maintenance-end":
    case "security-end":
    case "billing":
    case "forced-upgrade":
      return "restricted";
    case "creation-block":
    case "update-block":
    case "api-disablement":
    case "shutdown":
      return "blocked";
  }
}

const statusRank: Record<ConsequenceStatus, number> = {
  available: 0,
  unknown: 1,
  uncertain: 2,
  deprecated: 3,
  restricted: 4,
  blocked: 5,
};

function operationKey(operation: ConsequenceOperation, scope: ConsequenceScope): string {
  return `${operation}\0${scope}`;
}

function boundaryLabel(milestone: ConsequenceMilestone): string {
  const bounds = milestoneBounds(milestone);
  return bounds.start === bounds.end ? bounds.start : `${bounds.start}..${bounds.end}`;
}

/** Sort milestones by effective day, then precision, then original declaration order. */
export function sortConsequenceMilestones(milestones: readonly ConsequenceMilestone[]): ConsequenceMilestone[] {
  return milestones
    .map((milestone, index) => ({ milestone, index, start: milestoneBounds(milestone).start }))
    .sort((a, b) => {
      if (a.start !== b.start) return a.start < b.start ? -1 : 1;
      const aRank = precisionRank[a.milestone.datePrecision] ?? 0;
      const bRank = precisionRank[b.milestone.datePrecision] ?? 0;
      if (aRank !== bRank) return aRank - bRank;
      return a.index - b.index;
    })
    .map(({ milestone }) => milestone);
}

/** Derive operation states from already-evaluated milestones. */
export function summarizeConsequenceOperations(
  milestones: readonly ConsequenceMilestone[],
  asOf: string | undefined,
): ConsequenceOperationState[] {
  const groups = new Map<
    string,
    { operation: ConsequenceOperation; scope: ConsequenceScope; items: ConsequenceMilestone[] }
  >();
  for (const milestone of milestones) {
    const key = operationKey(milestone.operation, milestone.scope);
    let group = groups.get(key);
    if (!group) {
      group = { operation: milestone.operation, scope: milestone.scope, items: [] };
      groups.set(key, group);
    }
    group.items.push(milestone);
  }
  const operations: ConsequenceOperationState[] = [];
  for (const group of groups.values()) {
    if (asOf === undefined) {
      operations.push({
        operation: group.operation,
        scope: group.scope,
        status: "unknown",
        evidence: group.items.map(({ id }) => id),
        reason: "No reference day was supplied; operation status was not evaluated.",
      });
      continue;
    }
    let chosen: ConsequenceStatus = "available";
    let evidence: string[] = [];
    let reason = "";
    const pending: string[] = [];
    for (const milestone of group.items) {
      const bounds = milestoneBounds(milestone);
      if (asOf < bounds.start) {
        pending.push(milestone.id);
        continue;
      }
      const insideUncertain = milestone.datePrecision !== "day" && asOf <= bounds.end;
      // A conditional charge or forced action depends on enrollment the caller has not proven.
      const conditional =
        milestone.projection === "conditional" &&
        (milestone.event === "billing" || milestone.event === "forced-upgrade");
      const status: ConsequenceStatus = insideUncertain || conditional ? "uncertain" : eventStatus(milestone.event);
      if (status === "uncertain") {
        if (statusRank.uncertain > statusRank[chosen]) {
          chosen = "uncertain";
          evidence = [milestone.id];
          reason = insideUncertain
            ? `Boundary ${milestone.event} is uncertain within ${bounds.start}..${bounds.end} (${milestone.id}).`
            : `Conditional ${milestone.event} from ${boundaryLabel(milestone)} applies only if its conditions hold (${milestone.id}).`;
        } else if (chosen === "uncertain") {
          evidence.push(milestone.id);
        }
        continue;
      }
      if (statusRank[status] > statusRank[chosen]) {
        chosen = status;
        evidence = [milestone.id];
        reason = `${milestone.event} applies on ${boundaryLabel(milestone)} (${milestone.id}).`;
      } else if (status === chosen) {
        evidence.push(milestone.id);
      }
    }
    if (chosen === "available") {
      evidence = pending;
      const labels = group.items
        .map((milestone) => `${milestone.event} on ${boundaryLabel(milestone)} (${milestone.id})`)
        .join("; ");
      reason = pending.length
        ? `Documented boundary: ${labels}; the operation remains available before that date.`
        : "No documented boundary establishes availability.";
      if (!pending.length) {
        chosen = "unknown";
      }
    }
    operations.push({ operation: group.operation, scope: group.scope, status: chosen, evidence, reason });
  }
  return operations;
}

function toOutputMilestone(ruleId: string, definition: ConsequenceMilestoneDefinition): ConsequenceMilestone {
  const source: ConsequenceSourceOut = {
    title: definition.source.title,
    url: definition.source.url,
    pointer: definition.source.pointer,
    ...(definition.source.accessedAt ? { accessedAt: definition.source.accessedAt } : {}),
    ...(definition.source.archiveUrl ? { archiveUrl: definition.source.archiveUrl } : {}),
    ...(definition.source.archivedAt ? { archivedAt: definition.source.archivedAt } : {}),
  };
  return {
    id: `${ruleId}:${definition.id}`,
    ruleId,
    event: definition.event,
    operation: definition.operation,
    scope: definition.scope,
    ...(definition.date !== undefined ? { date: definition.date } : {}),
    ...(definition.range !== undefined ? { range: definition.range } : {}),
    datePrecision: definition.datePrecision,
    projection: definition.projection,
    source,
    ...(definition.note !== undefined ? { note: definition.note } : {}),
  };
}
type ConsequenceSourceOut = ConsequenceMilestone["source"];

/** Evaluate explicit consequence milestones declared on a rule. Returns undefined when none are declared. */
export function evaluateRuleConsequences(
  rule: { id: string; consequences?: readonly ConsequenceMilestoneDefinition[] },
  asOf: string | undefined,
): MatchConsequences | undefined {
  if (!rule.consequences || rule.consequences.length === 0) return undefined;
  const milestones = sortConsequenceMilestones(rule.consequences.map((item) => toOutputMilestone(rule.id, item)));
  return {
    milestones,
    operations: summarizeConsequenceOperations(milestones, asOf),
  };
}

/** Build a legacy single-deadline fallback milestone for rules without structured consequences. */
export function legacyConsequenceMilestones(
  ruleId: string,
  event: LifecycleEvent,
  deadline: string | null,
  datePrecision: "day" | "month" | undefined,
  sources: readonly EvidenceSource[],
  projected = false,
): MatchConsequences {
  if (deadline === null) return { milestones: [], operations: [] };
  const first = sources[0];
  if (!first) return { milestones: [], operations: [] };
  const mapped = mapLegacyEvent(event);
  const date = datePrecision === "month" ? deadline.slice(0, 7) : deadline;
  const source: Source = first;
  const definition: ConsequenceMilestoneDefinition = {
    id: "legacy",
    event: mapped,
    operation: "use",
    scope: "package",
    date,
    datePrecision: datePrecision === "month" ? "month" : "day",
    projection: projected || event === "scheduled-end-of-life" ? "projected" : "documented",
    source: {
      title: source.title,
      url: source.url,
      pointer: source.pointer ?? "rule",
      ...(source.accessedAt ? { accessedAt: source.accessedAt } : {}),
      ...(source.archiveUrl ? { archiveUrl: source.archiveUrl } : {}),
      ...(source.archivedAt ? { archivedAt: source.archivedAt } : {}),
    },
    note: "Derived from the legacy rule deadline; no separate operation milestones were documented.",
  };
  const milestone = toOutputMilestone(ruleId, definition);
  const milestones = [milestone];
  return { milestones, operations: summarizeConsequenceOperations(milestones, undefined) };
}

/** Map a check() short event back to a consequence event for legacy timeline fallback. */
export function mapLegacyCheckEvent(
  event: "deprecated" | "unsupported" | "end-of-life" | "removed" | "scheduled",
): ConsequenceMilestone["event"] {
  switch (event) {
    case "deprecated":
      return "deprecation";
    case "unsupported":
      return "maintenance-end";
    case "scheduled":
      return "maintenance-end";
    case "end-of-life":
    case "removed":
      return "maintenance-end";
  }
}

function mapLegacyEvent(event: LifecycleEvent): ConsequenceMilestone["event"] {
  switch (event) {
    case "deprecated":
      return "deprecation";
    case "end-of-active-support":
    case "end-of-support":
    case "end-of-extended-support":
    case "end-of-life":
    case "removed":
    case "scheduled-end-of-life":
      return "maintenance-end";
  }
}

/** Build one legacy fallback milestone from a check() match. */
export function legacyCheckMilestone(
  ruleId: string,
  event: "deprecated" | "unsupported" | "end-of-life" | "removed" | "scheduled",
  date: string | null,
  datePrecision: "day" | "month" | undefined,
  sources: readonly EvidenceSource[],
): ConsequenceMilestone | undefined {
  if (date === null) return undefined;
  const first = sources[0];
  if (!first) return undefined;
  const definition: ConsequenceMilestoneDefinition = {
    id: "legacy",
    event: mapLegacyCheckEvent(event),
    operation: "use",
    scope: "package",
    date: datePrecision === "month" ? date.slice(0, 7) : date,
    datePrecision: datePrecision === "month" ? "month" : "day",
    projection: event === "scheduled" ? "projected" : "documented",
    source: {
      title: first.title,
      url: first.url,
      pointer: first.pointer ?? "rule",
      ...(first.accessedAt ? { accessedAt: first.accessedAt } : {}),
      ...(first.archiveUrl ? { archiveUrl: first.archiveUrl } : {}),
      ...(first.archivedAt ? { archivedAt: first.archivedAt } : {}),
    },
    note: "Derived from the legacy rule deadline; no separate operation milestones were documented.",
  };
  return toOutputMilestone(ruleId, definition);
}
