import type { RegistryV2Rule } from "../../../src/registry.js";
import { monthEnd, replayManagedCalendar, type Calendar, type ScheduleRow } from "../../importers/managed-calendars.js";
import type { Capture } from "./claim.js";

const standard = new Set(["end-of-support", "end-of-life", "scheduled-end-of-life"]);
const phaseOf = (rule: RegistryV2Rule) =>
  standard.has(rule.event) ? "standard" : rule.event === "end-of-extended-support" ? "extended" : undefined;

export function managedCalendarEvidence(calendars: readonly Calendar[], captures: ReadonlyMap<string, Capture>) {
  const known = new Map(calendars.map((item) => [item.purl, item]));
  const cache = new Map<string, ScheduleRow[]>();
  function rowsFor(rule: RegistryV2Rule, archived: boolean): ScheduleRow[] {
    const calendar = known.get(rule.purl);
    if (!calendar) return [];
    const urls = new Set(calendar.tables.map(({ url }) => url));
    const sources = rule.sources.filter(({ url }) => urls.has(url));
    const responses = sources.map(
      ({ url, archiveUrl }) => [url, captures.get((archived && archiveUrl) || url)] as const,
    );
    const key = JSON.stringify([rule.purl, ...responses.map(([url, capture]) => [url, capture?.url])]);
    const old = cache.get(key);
    if (old) return old;
    const bodies = new Map(responses.flatMap(([url, capture]) => (capture ? ([[url, capture.body]] as const) : [])));
    const tables = calendar.tables.filter(({ url }) => bodies.has(url));
    let rows: ScheduleRow[] = [];
    try {
      rows = replayManagedCalendar({ ...calendar, tables }, bodies).rows;
    } catch {
      // Changed or missing calendar tables do not establish a claim.
    }
    cache.set(key, rows);
    return rows;
  }

  const claim = (rule: RegistryV2Rule) => {
    const phase = phaseOf(rule);
    if (!phase || !rule.deadline) return;
    const matches = rowsFor(rule, true).filter(
      (row) => row.vers === rule.vers && row[phase] && !row.reason && (phase !== "extended" || !row.extendedReason),
    );
    if (!matches.length || new Set(matches.map((row) => row[phase])).size !== 1) return;
    return {
      location: matches[0]!.url,
      date: matches[0]![phase] === rule.deadline,
      authoritative: true,
      reason: undefined,
    };
  };
  return {
    claim,
    complementary(left: RegistryV2Rule, right: RegistryV2Rule) {
      if (!known.has(left.purl) || left.purl !== right.purl || left.vers !== right.vers) return false;
      const end =
        phaseOf(left) === "standard" && phaseOf(right) === "extended"
          ? left
          : phaseOf(right) === "standard" && phaseOf(left) === "extended"
            ? right
            : undefined;
      const extended = end === left ? right : left;
      return (
        !!end?.deadline &&
        !!extended.deadline &&
        end.deadline < extended.deadline &&
        claim(end)?.date === true &&
        claim(extended)?.date === true
      );
    },
    supported(rule: RegistryV2Rule, versionRange: string, today: string) {
      const rows = rowsFor(rule, false).filter(({ vers }) => vers === versionRange);
      return rows.some((row) => {
        if (!row.start || row.start > today) return false;
        if (
          rows.some(
            (other) =>
              other.version === row.version &&
              (other.standard !== row.standard || (!row.standard && other.standardText !== row.standardText)),
          )
        )
          return false;
        if (!row.reason && row.standard) return row.standard >= today;
        // A later month proves current support, even when the vendor has not published an end day.
        const endMonth = monthEnd(row.standardText)?.slice(0, 7);
        return row.reason === "Vendor publishes no exact calendar day." && !!endMonth && endMonth > today.slice(0, 7);
      });
    },
  };
}
